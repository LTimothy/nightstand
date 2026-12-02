"""Tests for pump-stall detection (service_health.update_pump_health).

Root cause: the hub water-temperature sensor sits next to the TEC
(heating/cooling element), not in the bed. If the pump stalls while the TEC
keeps drawing current, the sensor reads stagnant water next to a powered
heating element, a runaway number, not bed temperature. Reported by a
free-sleep user (side ran to 102F overnight against an 84F setpoint) and
documented independently by sleepypod/core's ADR 0022.

Run locally (needs cbor2, not part of the node CI):
    python3 -m pytest biometrics/__tests__/test_pump_health.py -v
(also runs under plain unittest: python3 -m unittest discover ...)
"""
import time
import unittest
from unittest import mock

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import logging
import get_logger as _gl

_gl._get_file_handler = lambda data_folder_path, name: logging.NullHandler()

from get_logger import get_logger, LOGGER_NAMES

for _name in LOGGER_NAMES:
    get_logger(_name)

import service_health


def _frame(left_rpm=1950, left_current=12.0, left_water=True,
           right_rpm=2000, right_current=8.0, right_water=True, ts=None):
    # Live frames carry epoch seconds (e.g. 1783654226); default to "now" so
    # frames pass the staleness guard.
    return {
        'type': 'frzHealth',
        'ts': int(time.time()) if ts is None else ts,
        'left': {'tec': {'current': left_current}, 'pump': {'mode': 'pwm', 'rpm': left_rpm, 'water': left_water}},
        'right': {'tec': {'current': right_current}, 'pump': {'mode': 'pwm', 'rpm': right_rpm, 'water': right_water}},
    }


def _quiet_frame(ts=None):
    # A side that's fully powered off stops carrying live TEC/pump numbers.
    return {'type': 'frzHealth', 'ts': int(time.time()) if ts is None else ts, 'left': {}, 'right': {}}


class TestPumpHealth(unittest.TestCase):
    def setUp(self):
        # Fresh dwell-counter state per test, and capture update_health calls
        # instead of hitting the network.
        service_health._pump_state = {
            'left': service_health.new_pump_state(),
            'right': service_health.new_pump_state(),
        }
        self.calls = []
        self._orig_update_health = service_health.update_health
        # Whether the server accepts a post; update_health returns it.
        self.post_ok = True

        def fake_update_health(job_key, status, message=''):
            self.calls.append((job_key, status, message))
            return self.post_ok

        service_health.update_health = fake_update_health
        # The tests below model a side that is switched on with a stalled
        # pump, so the server answers "on" unless a test says otherwise. It
        # also keeps every test off the network.
        self.sides_on = {'left': True, 'right': True}
        self.intent_asks = 0
        self._orig_sides_commanded_on = service_health._sides_commanded_on

        def fake_sides_commanded_on():
            self.intent_asks += 1
            return self.sides_on

        service_health._sides_commanded_on = fake_sides_commanded_on

    def tearDown(self):
        service_health.update_health = self._orig_update_health
        service_health._sides_commanded_on = self._orig_sides_commanded_on

    def test_healthy_pump_reports_healthy_once(self):
        for _ in range(3):
            service_health.update_pump_health(_frame())
        # Only the first confirmed-healthy frame should report; no repeats.
        self.assertEqual(self.calls, [('pumpLeft', 'healthy', ''), ('pumpRight', 'healthy', '')])

    def test_pump_off_with_tec_idle_does_not_alert(self):
        # Side is off: TEC isn't drawing current, pump is idle at 0 RPM.
        # This must not be treated as a stall.
        for _ in range(10):
            service_health.update_pump_health(_frame(left_rpm=0, left_current=0.0, left_water=False))
        left_calls = [c for c in self.calls if c[0] == 'pumpLeft']
        self.assertEqual(left_calls, [])

    def test_sustained_stall_trips_after_dwell(self):
        # TEC actively driving but pump stalled (near-zero RPM), matches the
        # reported failure mode. Should not trip before the dwell window.
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES - 1):
            service_health.update_pump_health(_frame(left_rpm=5, left_current=12.0, left_water=False))
        self.assertEqual([c for c in self.calls if c[0] == 'pumpLeft'], [])

        service_health.update_pump_health(_frame(left_rpm=5, left_current=12.0, left_water=False))
        left_calls = [c for c in self.calls if c[0] == 'pumpLeft']
        self.assertEqual(len(left_calls), 1)
        self.assertEqual(left_calls[0][1], 'failed')
        self.assertIn('stall', left_calls[0][2].lower())

    def test_single_noisy_frame_does_not_trip(self):
        service_health.update_pump_health(_frame())
        service_health.update_pump_health(_frame(left_rpm=0, left_current=12.0, left_water=False))
        service_health.update_pump_health(_frame())
        left_calls = [c for c in self.calls if c[0] == 'pumpLeft' and c[1] == 'failed']
        self.assertEqual(left_calls, [])

    def test_recovers_after_dwell(self):
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(left_rpm=5, left_current=12.0, left_water=False))
        self.calls.clear()

        for _ in range(service_health._PUMP_RECOVERY_DWELL_FRAMES):
            service_health.update_pump_health(_frame())
        left_calls = [c for c in self.calls if c[0] == 'pumpLeft']
        self.assertEqual(len(left_calls), 1)
        self.assertEqual(left_calls[0][1], 'healthy')

    # A Pod 3 sends TEC current in frzHealth but no pump rpm and no water
    # flag. No rpm is no evidence of a stall, so a switched-on side with an
    # active TEC must not latch one; the side is reported as not checked.

    def _no_rpm_frame(self, left_water=None):
        frame = _frame(left_current=12.0)
        del frame['left']['pump']['rpm']
        if left_water is None:
            del frame['left']['pump']['water']
        else:
            frame['left']['pump']['water'] = left_water
        return frame

    def _left_calls(self):
        return [c for c in self.calls if c[0] == 'pumpLeft']

    NOT_CHECKED = ('pumpLeft', 'healthy', service_health.PUMP_NOT_CHECKED_MESSAGE)

    def test_missing_rpm_with_tec_active_does_not_stall(self):
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * 10):
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])
        self.assertFalse(service_health._pump_state['left']['is_stalled'])
        self.assertEqual(service_health._pump_state['left']['consecutive_stall'], 0)
        # Nothing to resolve, so the server is never asked.
        self.assertEqual(self.intent_asks, 0)

    def test_missing_rpm_with_no_pump_data_does_not_stall(self):
        frame = _frame(left_current=12.0)
        frame['left']['pump'] = {}
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * 3):
            service_health.update_pump_health(frame)
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])
        self.assertEqual(self.intent_asks, 0)

    def test_missing_rpm_replaces_a_stored_status_on_the_first_frame(self):
        # servicesDB can still hold a false stall latched by an older version,
        # or "circulating normally". Neither is true of an unchecked pump.
        service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])

    def test_missing_rpm_with_water_false_still_stalls(self):
        # A water flag that reads False is evidence of a stall on its own.
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame(left_water=False))
        left = self._left_calls()
        self.assertEqual([c[1] for c in left], ['failed'])
        self.assertTrue(service_health._pump_state['left']['is_stalled'])

    def test_missing_rpm_with_water_true_is_not_checked(self):
        # water True alone does not say the pump is turning.
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * 3):
            service_health.update_pump_health(self._no_rpm_frame(left_water=True))
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])

    def test_low_rpm_still_stalls_next_to_a_side_with_no_rpm(self):
        # The right side reports a real stopped pump; the left reports none.
        frame = self._no_rpm_frame()
        frame['right']['pump']['rpm'] = 0
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(frame)
        failed = [c for c in self.calls if c[1] == 'failed']
        self.assertEqual([c[0] for c in failed], ['pumpRight'])
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])

    # On a side that has reported rpm, a frame without it counts toward a
    # stall exactly as it always did: only a side that has never sent rpm
    # is treated differently.

    def test_rpm_gaps_do_not_erase_stall_evidence(self):
        # A stopped pump whose rpm drops out of every sixth frame still stalls.
        # Counting the frames without rpm as quiet would reset the count every
        # sixth frame, so it would never latch.
        for _ in range(4):
            for _ in range(service_health._PUMP_STALL_DWELL_FRAMES - 1):
                service_health.update_pump_health(_frame(left_rpm=0, left_current=12.0))
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual([c[1] for c in self._left_calls()], ['failed'])
        self.assertTrue(service_health._pump_state['left']['is_stalled'])

    def test_rpm_gap_keeps_a_latched_stall(self):
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(left_rpm=5, left_current=12.0, left_water=False))
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        self.calls.clear()

        # Frames without rpm don't clear the warning, or post anything.
        for _ in range(service_health._PUMP_RECOVERY_DWELL_FRAMES * 3):
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        self.assertEqual(self._left_calls(), [])

        # rpm coming back is what clears it.
        for _ in range(service_health._PUMP_RECOVERY_DWELL_FRAMES):
            service_health.update_pump_health(_frame())
        self.assertFalse(service_health._pump_state['left']['is_stalled'])
        self.assertEqual(self._left_calls(), [('pumpLeft', 'healthy', '')])

    def test_a_latched_stall_clears_when_switched_off_during_an_rpm_gap(self):
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(left_rpm=5, left_current=12.0, left_water=False))
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        self.calls.clear()

        self.sides_on = {'left': False, 'right': True}
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertFalse(service_health._pump_state['left']['is_stalled'])
        self.assertEqual(self._left_calls(), [('pumpLeft', 'healthy', '')])

    def test_rpm_that_stops_on_a_switched_on_side_is_a_stall(self):
        # A side that sent rpm and then stops sending it is read as a stopped
        # pump, as it always was, not as a Pod that doesn't report rpm.
        service_health.update_pump_health(_frame())
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual([c[1] for c in self._left_calls()], ['healthy', 'failed'])
        self.assertNotIn(self.NOT_CHECKED, self._left_calls())

    def test_rpm_seen_resets_on_restart(self):
        # rpm_seen lives in memory only: after a restart, a side that sends
        # no rpm reads "Not checked", replacing the stall it had before.
        service_health.update_pump_health(_frame())
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual([c[1] for c in self._left_calls()], ['healthy', 'failed'])
        self.calls.clear()

        service_health._pump_state = {
            'left': service_health.new_pump_state(),
            'right': service_health.new_pump_state(),
        }
        service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])

    def test_rpm_gaps_on_a_running_pump_post_once(self):
        # A pump that reports rpm is never "Not checked", even when some of
        # its frames come without it.
        for _ in range(10):
            service_health.update_pump_health(_frame())
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual(self._left_calls(), [('pumpLeft', 'healthy', '')])

    def test_water_false_without_rpm_stalls_on_a_side_that_sent_rpm(self):
        service_health.update_pump_health(_frame())
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame(left_water=False))
        self.assertEqual([c[1] for c in self._left_calls()], ['healthy', 'failed'])

    def test_not_checked_is_tried_again_when_the_server_does_not_accept_it(self):
        # A false stall stored by an older version stays until "Not checked"
        # replaces it, so a failed post is retried, but not on every frame.
        self.post_ok = False
        service_health.update_pump_health(self._no_rpm_frame())
        service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])
        self.assertFalse(service_health._pump_state['left']['reported_unchecked'])

        self.post_ok = True
        later = time.time() + service_health.PUMP_NOT_CHECKED_RETRY_SECONDS + 1
        frame = self._no_rpm_frame()
        frame['ts'] = int(later)
        with mock.patch.object(service_health.time, 'time', return_value=later):
            for _ in range(3):
                service_health.update_pump_health(frame)
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED, self.NOT_CHECKED])
        self.assertTrue(service_health._pump_state['left']['reported_unchecked'])

    def _at(self, seconds_from_now, frames):
        # Feeds frames as if seconds_from_now had passed.
        later = time.time() + seconds_from_now
        with mock.patch.object(service_health.time, 'time', return_value=later):
            for frame in frames:
                frame['ts'] = int(later)
                service_health.update_pump_health(frame)

    def _stall_frames(self):
        return [self._no_rpm_frame(left_water=False) for _ in range(service_health._PUMP_STALL_DWELL_FRAMES)]

    def test_a_stall_replacing_not_checked_is_tried_again(self):
        # A rejected stall post would leave the row on "Not checked".
        service_health.update_pump_health(self._no_rpm_frame())
        self.post_ok = False
        for frame in self._stall_frames() + self._stall_frames():
            service_health.update_pump_health(frame)
        self.assertEqual([c[1] for c in self._left_calls()], ['healthy', 'failed'])

        self.post_ok = True
        self._at(service_health.PUMP_NOT_CHECKED_RETRY_SECONDS + 1, self._stall_frames())
        self.assertEqual([c[1] for c in self._left_calls()], ['healthy', 'failed', 'failed'])

    def test_rpm_replacing_not_checked_is_tried_again(self):
        # A rejected healthy post would leave "Not checked" on a pump that
        # now reports its speed.
        service_health.update_pump_health(self._no_rpm_frame())
        self.post_ok = False
        for _ in range(3):
            service_health.update_pump_health(_frame())
        plain = ('pumpLeft', 'healthy', '')
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED, plain])

        self.post_ok = True
        self._at(service_health.PUMP_NOT_CHECKED_RETRY_SECONDS + 1, [_frame() for _ in range(3)])
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED, plain, plain])

    def test_recovery_to_not_checked_waits_out_the_retry_interval(self):
        service_health.update_pump_health(self._no_rpm_frame())
        for frame in self._stall_frames():
            service_health.update_pump_health(frame)
        self.post_ok = False
        recovery = [self._no_rpm_frame() for _ in range(service_health._PUMP_RECOVERY_DWELL_FRAMES)]
        for frame in recovery + self._stall_frames() + recovery:
            service_health.update_pump_health(frame)
        left = self._left_calls()
        # The second recovery comes too soon after the rejected first one.
        self.assertEqual([c[1] for c in left], ['healthy', 'failed', 'healthy', 'failed'])
        self.assertEqual(left[2], self.NOT_CHECKED)

        self.post_ok = True
        self._at(service_health.PUMP_NOT_CHECKED_RETRY_SECONDS + 1, [self._no_rpm_frame() for _ in range(3)])
        self.assertEqual(self._left_calls()[4:], [self.NOT_CHECKED])

    def test_rejected_posts_are_not_retried_on_a_side_that_sends_rpm(self):
        # As on dev: only "Not checked" and what replaces it are retried.
        self.post_ok = False
        for _ in range(3):
            service_health.update_pump_health(_frame())
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(left_rpm=5, left_water=False))
        self._at(service_health.PUMP_NOT_CHECKED_RETRY_SECONDS + 1,
                 [_frame(left_rpm=5, left_water=False) for _ in range(service_health._PUMP_STALL_DWELL_FRAMES)])
        self.assertEqual([c[1] for c in self._left_calls()], ['healthy', 'failed'])

    def test_not_checked_is_posted_again_after_a_stall_clears(self):
        # The row reads "Not checked" and a water: False stall replaces it.
        # Recovering on frames without rpm goes straight back to "Not
        # checked", not to "Circulating normally" first.
        service_health.update_pump_health(self._no_rpm_frame())
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame(left_water=False))
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        for _ in range(service_health._PUMP_RECOVERY_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertFalse(service_health._pump_state['left']['is_stalled'])

        for _ in range(3):
            service_health.update_pump_health(self._no_rpm_frame())
        left = self._left_calls()
        self.assertEqual([c[1] for c in left], ['healthy', 'failed', 'healthy'])
        self.assertEqual(left[0], self.NOT_CHECKED)
        self.assertEqual(left[2], self.NOT_CHECKED)

    def test_not_checked_is_posted_again_after_a_side_off_clear(self):
        # Same, with the stall cleared by switching the side off.
        service_health.update_pump_health(self._no_rpm_frame())
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame(left_water=False))
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        self.sides_on = {'left': False, 'right': True}
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(self._no_rpm_frame(left_water=False))
        self.assertFalse(service_health._pump_state['left']['is_stalled'])
        self.assertEqual(self._left_calls()[-1], ('pumpLeft', 'healthy', ''))

        service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual(self._left_calls()[-1], self.NOT_CHECKED)

    def test_rpm_after_a_recovery_to_not_checked_posts_plain_healthy(self):
        # A water: False stall recovers to "Not checked"; once rpm arrives
        # with a healthy pump, the row must go back to "Circulating normally".
        service_health.update_pump_health(self._no_rpm_frame())
        for frame in self._stall_frames():
            service_health.update_pump_health(frame)
        for _ in range(3):
            service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual(self._left_calls()[-1], self.NOT_CHECKED)
        for _ in range(3):
            service_health.update_pump_health(_frame())
        self.assertEqual(self._left_calls()[-1], ('pumpLeft', 'healthy', ''))

    def test_a_queued_not_checked_is_dropped_once_rpm_arrives(self):
        # A rejected "Not checked" isn't sent at the deadline if rpm has
        # turned up since, even when no healthy frame has cleared it.
        self.post_ok = False
        service_health.update_pump_health(self._no_rpm_frame())
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])
        idle = _frame(left_rpm=0, left_current=0.5)
        service_health.update_pump_health(idle)
        self.post_ok = True
        self._at(service_health.PUMP_NOT_CHECKED_RETRY_SECONDS + 1,
                 [_frame(left_rpm=0, left_current=0.5) for _ in range(3)])
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED])

    def test_rpm_turning_up_replaces_not_checked(self):
        for _ in range(3):
            service_health.update_pump_health(self._no_rpm_frame())
        for _ in range(3):
            service_health.update_pump_health(_frame())
        self.assertEqual(self._left_calls(), [self.NOT_CHECKED, ('pumpLeft', 'healthy', '')])

    def test_missing_fields_are_skipped_not_crashed(self):
        service_health.update_pump_health(_quiet_frame())
        self.assertEqual(self.calls, [])

    def test_stalled_latch_clears_once_side_goes_fully_quiet(self):
        # Trip a stall, then simulate the side powering off: frzHealth stops
        # carrying live TEC/pump numbers for it (empty dict), same shape as
        # test_missing_fields_are_skipped_not_crashed. A latch that trips
        # right before power-off must still be able to self-clear instead of
        # staying 'failed' forever with no more qualifying frames to receive.
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(left_rpm=5, left_current=12.0, left_water=False))
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        self.calls.clear()

        for _ in range(service_health._PUMP_RECOVERY_DWELL_FRAMES):
            service_health.update_pump_health(_quiet_frame())
        left_calls = [c for c in self.calls if c[0] == 'pumpLeft']
        self.assertEqual(len(left_calls), 1)
        self.assertEqual(left_calls[0][1], 'healthy')
        self.assertFalse(service_health._pump_state['left']['is_stalled'])

    def test_transition_trace_fires_only_when_pump_ok_changes(self):
        # The per-frame trace records rpm but not the rest of the frame, which
        # is what is needed to tell a commanded-off side from a stalled one.
        # Dump the whole frame on the frames where that state flips, and only
        # those, so the diagnostic costs a few lines a day rather than one per
        # frame.
        logger = service_health.logger
        with self.assertLogs(logger, level='INFO') as captured:
            # first frame ever seen: None -> True is a transition
            service_health.update_pump_health(_frame())
            # steady state, no further transitions
            for _ in range(3):
                service_health.update_pump_health(_frame())
            # pump stops reporting rpm: True -> False
            service_health.update_pump_health(_frame(left_rpm=0))

        lines = [r.getMessage() for r in captured.records
                 if 'transition' in r.getMessage() and ' left ' in r.getMessage()]
        self.assertEqual(len(lines), 2)
        self.assertIn('pump_ok None -> True', lines[0])
        self.assertIn('pump_ok True -> False', lines[1])
        # the whole pump dict rides along, which is the point of the line
        self.assertIn("'mode': 'pwm'", lines[1])

    def test_per_frame_trace_logs_only_when_the_reading_changes(self):
        # One line per frame was about 1 MB a day of flash writes. Keep the
        # trace on the frames where the TEC or pump state changes.
        with self.assertLogs(service_health.logger, level='DEBUG') as captured:
            for _ in range(4):
                service_health.update_pump_health(_frame())
            for _ in range(3):
                service_health.update_pump_health(_frame(left_rpm=0))
            service_health.update_pump_health(_frame())

        lines = [r.getMessage() for r in captured.records
                 if r.getMessage().startswith('pump health left:')]
        self.assertEqual(len(lines), 3)
        self.assertIn('pump_ok=True', lines[0])
        self.assertIn('pump_ok=False', lines[1])
        self.assertIn('pump_ok=True', lines[2])

    # A stopped pump is only a stall on a side that is meant to be running.
    # Eleven days of frames showed rpm at 0 for exactly the hours the schedule
    # had a side off, with TEC current never below 7A and pump mode unchanged,
    # so nothing in the frame tells switched-off from stalled. The server does.
    OFF_FRAME = dict(left_rpm=0, left_current=10.0, left_water=True)

    def test_a_side_switched_off_does_not_raise_a_stall(self):
        # The daily false alarm: the schedule powers the side off.
        self.sides_on = {'left': False, 'right': True}
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * 10):
            service_health.update_pump_health(_frame(**self.OFF_FRAME))
        failed = [c for c in self.calls if c[0] == 'pumpLeft' and c[1] == 'failed']
        self.assertEqual(failed, [])

    def test_a_side_switched_off_still_reports_healthy(self):
        # Otherwise a pod that starts while a side is off never reports that
        # side at all, and the Status page shows it as never checked.
        self.sides_on = {'left': False, 'right': True}
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(**self.OFF_FRAME))
        self.assertIn(('pumpLeft', 'healthy', ''), self.calls)

    def test_a_side_switched_on_with_a_stopped_pump_is_a_stall(self):
        # The case the monitor exists for, including a pump that never spins
        # up after the side is switched on.
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(**self.OFF_FRAME))
        failed = [c for c in self.calls if c[0] == 'pumpLeft' and c[1] == 'failed']
        self.assertEqual(len(failed), 1)

    def test_a_stall_clears_when_the_side_is_switched_off(self):
        # Recovery used to need the pump spinning again, which a switched-off
        # side never does, so a stall latched just before power-off stayed.
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(**self.OFF_FRAME))
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        self.calls.clear()

        self.sides_on = {'left': False, 'right': True}
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(**self.OFF_FRAME))
        self.assertFalse(service_health._pump_state['left']['is_stalled'])
        self.assertIn(('pumpLeft', 'healthy', ''), self.calls)

    def test_no_stall_is_declared_when_the_server_cannot_say(self):
        # No evidence the side is meant to be running is not evidence of a
        # stall. If the server is unreachable there is no Status page to show
        # one on either.
        self.sides_on = None
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * 3):
            service_health.update_pump_health(_frame(**self.OFF_FRAME))
        failed = [c for c in self.calls if c[0] == 'pumpLeft' and c[1] == 'failed']
        self.assertEqual(failed, [])

    def test_the_server_is_asked_once_per_dwell_window_not_per_frame(self):
        # Every ask is a round trip to the hardware socket.
        self.sides_on = {'left': False, 'right': False}
        windows = 5
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * windows):
            service_health.update_pump_health(_frame(
                left_rpm=0, left_current=10.0, right_rpm=0, right_current=10.0))
        # both sides share one answer per frame that needs it
        self.assertEqual(self.intent_asks, windows)

    def test_a_running_pump_never_asks(self):
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * 3):
            service_health.update_pump_health(_frame())
        self.assertEqual(self.intent_asks, 0)

    # Replayed/stale frames (RAW-file fallback re-reads from byte 0 on
    # startup; the durable NATS consumer replays its acked backlog after a
    # restart) must not advance the dwell counters. Same bug class as
    # update_sensor_temps, see test_sensor_temps.py.

    def test_stale_frames_do_not_trip_stall(self):
        stale_ts = int(time.time()) - 3600
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * 2):
            service_health.update_pump_health(
                _frame(left_rpm=5, left_current=12.0, left_water=False, ts=stale_ts))
        self.assertEqual(self.calls, [])
        self.assertEqual(service_health._pump_state['left']['consecutive_stall'], 0)

    def test_stale_frames_do_not_clear_latched_stall(self):
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES):
            service_health.update_pump_health(_frame(left_rpm=5, left_current=12.0, left_water=False))
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        self.calls.clear()

        stale_ts = int(time.time()) - 3600
        for _ in range(service_health._PUMP_RECOVERY_DWELL_FRAMES * 2):
            service_health.update_pump_health(_frame(ts=stale_ts))
        self.assertTrue(service_health._pump_state['left']['is_stalled'])
        self.assertEqual(self.calls, [])

    def test_stale_string_timestamp_is_dropped(self):
        # load_raw_files rewrites ts to a '%Y-%m-%d %H:%M:%S' UTC string;
        # a stale one must still be recognized as stale.
        from datetime import datetime, timezone
        stale = datetime.fromtimestamp(time.time() - 3600, timezone.utc).strftime('%Y-%m-%d %H:%M:%S')
        for _ in range(service_health._PUMP_STALL_DWELL_FRAMES * 2):
            service_health.update_pump_health(
                _frame(left_rpm=5, left_current=12.0, left_water=False, ts=stale))
        self.assertEqual(self.calls, [])

    def test_frame_without_ts_is_treated_as_live(self):
        frame = _frame()
        del frame['ts']
        for _ in range(3):
            service_health.update_pump_health(frame)
        self.assertEqual(self.calls, [('pumpLeft', 'healthy', ''), ('pumpRight', 'healthy', '')])


if __name__ == '__main__':
    unittest.main()
