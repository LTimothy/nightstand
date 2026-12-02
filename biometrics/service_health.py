import sys
import platform
import os
from datetime import datetime, timezone
import time

sys.path.append(os.getcwd())
if platform.system().lower() == 'linux':
    sys.path.append('/home/dac/free-sleep/biometrics/')

# This must run before the other local import in order to set up the logger
from get_logger import get_logger

logger = get_logger()

import urllib.request
import json

# Throttle sensor temp updates to avoid flooding the server
_last_sensor_temps_update: float = 0
SENSOR_TEMPS_UPDATE_INTERVAL = 30  # seconds
# Both ingest paths can hand update_sensor_temps() records far older than
# "now": the RAW-file fallback replays the current file from byte 0 on
# startup, and the NATS reader starts up to two minutes back in the stream.
# Posting those makes the API replay the old temperature history
# instead of tracking the sensor, and the wall-clock throttle compounds it by
# posting the oldest record of each 30s window. Mirrors RECENT_RECORD_WINDOW
# in stream/stream.py, which applies the same guard to piezo records.
SENSOR_TEMPS_MAX_RECORD_AGE = 120  # seconds


def frz_record_epoch(record: dict):
    """Epoch seconds of a frzTemp/frzHealth record's `ts`, or None if missing/unparseable.

    Live records carry epoch seconds; load_raw_files-style replays may have
    already rewritten `ts` to a '%Y-%m-%d %H:%M:%S' UTC string.
    """
    ts = record.get('ts')
    if isinstance(ts, bool):
        return None
    if isinstance(ts, (int, float)):
        return float(ts)
    if isinstance(ts, str):
        try:
            return datetime.strptime(ts, '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone.utc).timestamp()
        except ValueError:
            return None
    return None


def is_biometrics_enabled():
    """The Biometrics switch, or None when servicesDB.json is missing or unreadable."""
    try:
        services_db_file_path = os.path.join(logger.folder_path, 'lowdb', 'servicesDB.json')
        if os.path.isfile(services_db_file_path):
            print('Loading servicesDB.json...')
            with open(services_db_file_path) as file:
                services_db = json.load(file)
                return services_db["biometrics"]["enabled"]
        else:
            logger.error(f'File not found! {services_db_file_path}')
            return None
    except Exception as error:
        logger.error(f'Could not read whether biometrics is enabled: {error}')
        return None



def update_health(job_key: str, status: str, message: str = '', sensor_source=None) -> bool:
    """Posts a job status to the server. True once the server has accepted it."""
    try:
        logger.debug(f'Updating health status for {job_key} - {status} - {message}')

        biometrics = {
            "jobs": {
                job_key: {
                    "status": status,
                    "message": message,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                }
            }
        }
        if sensor_source is not None:
            biometrics["sensorSource"] = sensor_source
        data = json.dumps({"biometrics": biometrics}).encode("utf-8")

        req = urllib.request.Request(
            "http://127.0.0.1:3000/api/services",
            headers={"Content-Type": "application/json"},
            method="POST",
            data=data,
        )

        with urllib.request.urlopen(req, timeout=5) as response:
            if response.status == 200:
                logger.debug("Updated status successfully")
                return True
            print(f"Unexpected status: {response.status}")
            return False

    except Exception as error:
        logger.error('Failed updating calibration status')
        logger.error(error)
        return False


def update_sensor_temps(frz_temp_data: dict):
    """
    Updates sensor temperature readings from frzTemp data.
    Called by the biometrics stream processor when temperature readings are received.
    Throttled to avoid flooding the server (updates at most every 30 seconds).
    """
    global _last_sensor_temps_update

    now = time.time()

    # Drop replayed/stale records before the throttle check so they cannot
    # consume the 30s window and shadow the live records behind them. A
    # record with no parseable ts is treated as live rather than discarded.
    record_epoch = frz_record_epoch(frz_temp_data)
    if record_epoch is not None and now - record_epoch > SENSOR_TEMPS_MAX_RECORD_AGE:
        logger.debug(f'Skipping stale frzTemp record ({now - record_epoch:.0f}s old)')
        return

    # Throttle updates
    if now - _last_sensor_temps_update < SENSOR_TEMPS_UPDATE_INTERVAL:
        return
    _last_sensor_temps_update = now

    try:
        logger.debug(f'Updating sensor temps - amb={frz_temp_data.get("amb")}')

        # lastUpdated reflects when the reading was taken, not when it was
        # posted; stamping now() here is what hid the replay staleness.
        if record_epoch is not None:
            last_updated = datetime.fromtimestamp(record_epoch, timezone.utc).isoformat()
        else:
            last_updated = datetime.now(timezone.utc).isoformat()

        data = json.dumps({
            "biometrics": {
                "sensorTemps": {
                    "ambient": frz_temp_data.get("amb"),
                    "heatsink": frz_temp_data.get("hs"),
                    "left": frz_temp_data.get("left"),
                    "right": frz_temp_data.get("right"),
                    "lastUpdated": last_updated,
                }
            },
        }).encode("utf-8")

        req = urllib.request.Request(
            "http://127.0.0.1:3000/api/services",
            headers={"Content-Type": "application/json"},
            method="POST",
            data=data,
        )

        with urllib.request.urlopen(req, timeout=5) as response:
            if response.status == 200:
                logger.debug("Updated sensor temps successfully")
            else:
                logger.warning(f"Unexpected status updating sensor temps: {response.status}")

    except Exception as error:
        logger.error('Failed updating sensor temps')
        logger.error(error)


# Pump stall detection. The hub water-temperature sensor sits next to the
# heating/cooling element (TEC), not in the bed. While the pump circulates,
# it reads moving water leaving the bed, meaningful. If the pump stalls
# while the TEC keeps drawing current, the sensor reads stagnant water next
# to a powered heating element instead: a runaway number that doesn't
# reflect bed temperature. This exact failure mode was reported by a
# free-sleep user (side ran to 102F against an 84F setpoint overnight,
# cleared by a power cycle) and independently documented by sleepypod/core's
# ADR 0022. Verified against this pod's live frzHealth frames: pump RPM
# running ~1900-2000, TEC current several amps when actively heating/cooling
#, a >200 RPM floor while TEC is active is a wide, conservative margin.
_PUMP_RPM_STALL_THRESHOLD = 200
_PUMP_TEC_ACTIVE_AMPS = 1.0
# frzHealth frames arrive roughly once every 10s; 6 consecutive ~= 1 minute
# of sustained stall before alerting, 3 consecutive ~= 30s of recovery
# before clearing, avoids flapping on a single noisy frame in either
# direction.
#
# A stopped pump is only a stall on a side that is switched on, and nothing in
# the frame says which. Eleven days of it showed rpm at 0 for exactly the hours
# the power schedule had a side off, TEC current never below 7.2A in 96,247
# frames (so the 1.0A bar above never excludes anything), and pump mode still
# 'pwm' at rpm 0. So the server, which knows, is asked whether the side is on
# before a stall is declared. Do not tune these thresholds to compensate for a
# missing gate.
_PUMP_STALL_DWELL_FRAMES = 6
_PUMP_RECOVERY_DWELL_FRAMES = 3
# Same replay hazard as SENSOR_TEMPS_MAX_RECORD_AGE: the RAW-file fallback
# re-reads the current file from byte 0 on startup and the NATS reader
# starts up to two minutes back in the stream, so this function can
# receive frzHealth frames far older than "now". Each replayed frame
# advances the per-side dwell counters as if it were live, so a stale burst
# can trip a false pump-stall alert or clear a real latched one.
PUMP_HEALTH_MAX_RECORD_AGE = 120  # seconds
# The one Pod 3 these frames came from sends TEC current in frzHealth but no
# pump rpm and no water flag, so there is nothing to check its pump against.
# A side that has never reported rpm is reported as not checked rather than
# left on whatever an older version stored. The message names no cause: one
# rpm-less frame doesn't say why it's missing.
PUMP_NOT_CHECKED_MESSAGE = "Not checked: the Pod isn't reporting pump speed."
# The "Not checked" status is the only thing that replaces a false stall
# stored by an older version, and the row mustn't be left on it once it no
# longer applies. So a post of it, or of a status that replaces it, that the
# server didn't accept (it may not be listening yet at boot) is tried again,
# at most this often.
PUMP_NOT_CHECKED_RETRY_SECONDS = 60

def new_pump_state() -> dict:
    """Per-side dwell state. Shared with the tests so the two cannot drift."""
    return {
        'consecutive_stall': 0,
        'consecutive_healthy': 0,
        'is_stalled': False,
        'reported_healthy': False,
        'prev_pump_ok': None,
        'prev_trace': None,
        # Whether the server holds "Not checked" for this side.
        'reported_unchecked': False,
        # A (status, message) the server hasn't accepted yet, tried again at
        # retry_at. Only "Not checked" and statuses replacing it are kept.
        'pending': None,
        'retry_at': 0.0,
        # Whether this side has sent rpm since the service started. Once it
        # has, a frame without rpm counts toward a stall, as it always did.
        'rpm_seen': False,
    }


def _post_pump_status(state: dict, side: str, status: str, message: str, now: float):
    """Posts a side's pump status.

    "Not checked", or a status replacing it, is kept until the server accepts
    it and tried again at most once every PUMP_NOT_CHECKED_RETRY_SECONDS.
    Any other status is posted once, as it always was.
    """
    not_checked = message == PUMP_NOT_CHECKED_MESSAGE
    if not_checked:
        state['reported_healthy'] = False
    retried = not_checked or state['reported_unchecked']
    if retried and now < state['retry_at']:
        state['pending'] = (status, message)
        return
    accepted = update_health(f'pump{side.capitalize()}', status, message)
    if accepted or not retried:
        state['pending'] = None
        state['reported_unchecked'] = accepted and not_checked
        if state['reported_unchecked']:
            logger.info(f'Pump on {side} side is not checked: frzHealth carries no pump rpm')
    else:
        state['pending'] = (status, message)
        state['retry_at'] = now + PUMP_NOT_CHECKED_RETRY_SECONDS


_pump_state = {'left': new_pump_state(), 'right': new_pump_state()}


def _sides_commanded_on():
    """Which sides the server says are switched on, or None if it cannot say."""
    try:
        with urllib.request.urlopen('http://127.0.0.1:3000/api/deviceStatus', timeout=5) as response:
            status = json.load(response)
        return {side: bool((status.get(side) or {}).get('isOn')) for side in ('left', 'right')}
    except Exception as error:
        logger.warning(f'Could not read which sides are switched on: {error}')
        return None


def update_pump_health(frz_health_data: dict):
    """
    Watches frzHealth frames (pump RPM/water + TEC current per side) for a
    stalled-pump-while-heating condition and reports it to the Status page
    via the same update_health() job-status mechanism as other biometrics
    jobs. Called from the stream processor for every frzHealth frame.
    """
    # Drop replayed/stale frames before they can advance the dwell counters
    # with historical data. A frame with no parseable ts is treated as live
    # rather than discarded.
    now = time.time()
    record_epoch = frz_record_epoch(frz_health_data)
    if record_epoch is not None and now - record_epoch > PUMP_HEALTH_MAX_RECORD_AGE:
        logger.debug(f'Skipping stale frzHealth frame ({now - record_epoch:.0f}s old)')
        return

    # Fetched at most once per frame and only when a side needs it: every ask
    # is a round trip to the hardware socket.
    intent = {}

    def commanded_on(side):
        if 'sides' not in intent:
            intent['sides'] = _sides_commanded_on()
        return None if intent['sides'] is None else intent['sides'][side]

    try:
        for side in ('left', 'right'):
            side_data = frz_health_data.get(side) or {}
            tec = side_data.get('tec') or {}
            pump = side_data.get('pump') or {}
            current = tec.get('current')
            rpm = pump.get('rpm')
            water = pump.get('water')

            # Missing current/rpm can't confirm an active stall (tec_active
            # requires `current`), so treat it the same as "TEC not active"
            # rather than skipping the frame outright. A side that's fully
            # powered off stops carrying live TEC/pump numbers in frzHealth;
            # skipping froze the dwell counters entirely, so a stall latched
            # right before power-off could never reach the recovery dwell and
            # stayed 'failed' indefinitely.
            tec_active = current is not None and abs(current) >= _PUMP_TEC_ACTIVE_AMPS
            pump_ok = rpm is not None and rpm >= _PUMP_RPM_STALL_THRESHOLD and water is not False
            state = _pump_state[side]

            # Only where the TEC or pump state changes: once per frame was about 1 MB a day.
            trace = (tec_active, pump_ok)
            if state['prev_trace'] != trace:
                logger.debug(
                    f'pump health {side}: current={current} rpm={rpm} water={water} '
                    f'tec_active={tec_active} pump_ok={pump_ok} '
                    f'consecutive_stall={state["consecutive_stall"]} consecutive_healthy={state["consecutive_healthy"]}'
                )
            state['prev_trace'] = trace

            # Whole-frame dump on the frames where pump_ok flips, which is
            # where the pump starts or stops reporting rpm. Logged only on the
            # transition, a few times a day, not on every frame.
            if state.get('prev_pump_ok') != pump_ok:
                logger.info(
                    f'pump health {side} transition: pump_ok {state.get("prev_pump_ok")} '
                    f'-> {pump_ok}, pump={pump} tec={tec}'
                )
            state['prev_pump_ok'] = pump_ok

            # Some firmware never sends rpm in frzHealth (seen on one Pod 3:
            # TEC current is there, pump speed and the water flag never are).
            # On a side that hasn't sent rpm since the service started, a
            # frame without it can't confirm a stall any more than missing
            # current can, so it counts like a quiet one rather than as a
            # stopped pump, which latched a false stall every night such a
            # side was switched on. A water flag that reads False is still
            # stall evidence there. Once a side has sent rpm, a frame without
            # it counts toward a stall exactly as before, until the service
            # restarts: rpm_seen is kept in memory only, so after a restart a
            # side that sends no rpm reads "Not checked" again, replacing a
            # stored stall.
            if rpm is not None:
                state['rpm_seen'] = True
                # A "Not checked" still waiting to be accepted no longer applies.
                if state['pending'] and state['pending'][1] == PUMP_NOT_CHECKED_MESSAGE:
                    state['pending'] = None
            unchecked = (
                tec_active and rpm is None and water is not False
                and not state['rpm_seen']
            )
            if tec_active and not pump_ok and not unchecked:
                state['consecutive_stall'] += 1
                state['consecutive_healthy'] = 0
            else:
                state['consecutive_healthy'] += 1
                state['consecutive_stall'] = 0

            # Asked once per dwell window, not per frame: whether a side is on
            # only changes at a schedule boundary or a manual switch.
            at_dwell = (
                state['consecutive_stall'] > 0
                and state['consecutive_stall'] % _PUMP_STALL_DWELL_FRAMES == 0
            )
            side_on = commanded_on(side) if at_dwell else None

            if not state['is_stalled'] and at_dwell and side_on:
                state['is_stalled'] = True
                state['reported_healthy'] = True
                message = (
                    f'Pump stall suspected on {side} side: the side is switched on but the '
                    f'pump reports rpm={rpm}, water={water}. The hub temperature sensor '
                    f'may be reading stagnant water next to the heating element, not '
                    f'actual bed temperature.'
                )
                logger.error(message)
                _post_pump_status(state, side, 'failed', message, now)
            elif state['is_stalled'] and at_dwell and side_on is False:
                # A switched-off side never spins its pump back up, so waiting
                # for rpm to recover would latch the stall indefinitely.
                state['is_stalled'] = False
                logger.info(f'Pump on {side} side is no longer checked: the side was switched off')
                _post_pump_status(state, side, 'healthy', '', now)
            elif state['is_stalled'] and state['consecutive_healthy'] >= _PUMP_RECOVERY_DWELL_FRAMES:
                state['is_stalled'] = False
                logger.info(f'Pump on {side} side recovered: rpm={rpm}, water={water}')
                # Straight to "Not checked" on a side that still sends no
                # rpm, not a plain healthy that the next frame would replace.
                _post_pump_status(
                    state, side, 'healthy', PUMP_NOT_CHECKED_MESSAGE if unchecked else '', now,
                )
            elif (
                not state['is_stalled'] and not state['reported_healthy']
                and (pump_ok or (at_dwell and side_on is False))
            ):
                state['reported_healthy'] = True
                _post_pump_status(state, side, 'healthy', '', now)
            elif (
                not state['is_stalled'] and unchecked and not state['reported_unchecked']
                and not state['pending']
            ):
                # Posted when the row doesn't already say so: once per run,
                # so a status stored by an older version (a false stall, or
                # "circulating normally") is replaced, and again after any
                # other status replaces it. If rpm turns up later, the next
                # confirmed-healthy frame says so.
                _post_pump_status(state, side, 'healthy', PUMP_NOT_CHECKED_MESSAGE, now)
            elif state['pending'] and now >= state['retry_at']:
                _post_pump_status(state, side, *state['pending'], now)
    except Exception as error:
        logger.error('Failed updating pump health')
        logger.error(error)
