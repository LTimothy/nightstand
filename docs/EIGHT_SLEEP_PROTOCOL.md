# Eight Sleep Pod protocol notes

Unofficial notes on how the Pod's hardware is controlled and what telemetry it
writes. They combine my own tests with other independent reverse-engineering
projects, listed under [Credits & sources](#credits--sources).

- [Commands on `dac.sock`](#dacsock-the-hardware-control-socket), with
  [temperature levels](#temperature-levels-and-reported-targets),
  [priming](#priming-cancellation) and [alarms](#alarm-commands-on-a-pod-5)
- [Status fields](#device_status-response-fields)
- [Sensor records](#raw-biometrics-stream-record-types), with
  [pump telemetry](#pumpthermal-telemetry-frzhealth)
- [Telling Pod generations apart](#hardware-generation-detection)
- [Other Pod generations](#other-pod-generations)

Each entry carries a verification status:

| Mark | Status | Meaning |
| --- | --- | --- |
| ✅ | **Verified against my hardware** | I've sent or read this myself and confirmed the effect, or read live values from my Pod. |
| 📖 | **Documented elsewhere, not independently verified** | Another project states this; I haven't tested it myself. |
| ❌ | **Tested, did not work as documented** | I tried it on my hardware (Pod 5) and it didn't do what the source claimed, as of the date noted. |
| ❓ | **Unverified guess** | Nobody has confirmed this; it's a plausible name based on position or pattern only. |

## `dac.sock`, the hardware control socket

The Node server Nightstand inherits from free-sleep
(`server/src/8sleep/frankenServer.ts`, referred to internally as "Franken") is
the socket server at `dac.sock`. The Pod's own firmware component connects to
it as a client and answers text commands. Eight Sleep's own `dac` process
owned this socket before free-sleep replaced it.

- **Write** `<cmd>\n<arg>\n\n` when there is an argument, or `<cmd>\n\n`
  without one.
- **Read back** a newline-delimited response.

| # | Name | Args | Status | Notes |
|---|------|------|--------|-------|
| 0 | `HELLO` | none | ✅ | Returns `ok`. Used as a liveness check. |
| 1 | `SET_TEMP` | ? | ❓ | Named by position only; free-sleep sets temperature with 11/12 instead. |
| 2 | `SET_ALARM` | ? | ❓ | Named by position only; free-sleep uses 5/6 instead. Had no effect on a Pod 5, see [alarm commands on a Pod 5](#alarm-commands-on-a-pod-5). |
| 3 | `REBOOT` | none | 📖 (8rp) | Reboots the device. Free-sleep has this commented out as `RESET`; the daily reboot schedule reboots at the OS level instead. |
| 4 | `FORCE_RESET` | ? | ❓ | Commented out, never used or tested. |
| 5 | `ALARM_LEFT` | CBOR alarm string | ✅ | Free-sleep uses this actively. Encodes target time (unix ts), duration (seconds), vibration pattern (`double` or `rise`), power level (0-100). Nightstand sends `rise` only when both hub and cover are reported as Pod 5, otherwise `double`, see [other Pod generations](#other-pod-generations). |
| 6 | `ALARM_RIGHT` | CBOR alarm string | ✅ | Same shape as 5, right side. |
| 7 | `FORMAT` | ? | ❓ | Commented out, never used or tested. Sounds destructive: do not try without a strong reason and a backup plan. |
| 8 | `SET_SETTINGS` | CBOR settings string | ✅ | Free-sleep uses this actively. Encodes `gl`/`gr` (left/right piezo gains) and `lb` (LED brightness), see the settings observation below. |
| 9 | `LEFT_TEMP_DURATION` (aka `TURN_ON_LEFT`) | integer seconds | ✅ | Free-sleep uses this to turn a side on/off: `0` = off, `43200` (12h) = on. |
| 10 | `RIGHT_TEMP_DURATION` (aka `TURN_ON_RIGHT`) | integer seconds | ✅ | Same as 9, right side. |
| 11 | `TEMP_LEVEL_LEFT` | integer level, -100..100 | ✅ | Free-sleep uses this actively. Command transport verified. The app's legacy level-to-°F formula is not the firmware target scale (see below). |
| 12 | `TEMP_LEVEL_RIGHT` | integer level, -100..100 | ✅ | Same as 11, right side. |
| 13 | `PRIME` | none (arg ignored) | ✅ starts, ❌ can't stop | Starts a priming cycle. `isPriming` goes `true` ~10s after the command and clears on its own after ~11-12 minutes. No known way to stop one early (see [below](#priming-cancellation)). |
| 14 | `DEVICE_STATUS` | none | ✅ | Returns the full status blob: see [DEVICE_STATUS response fields](#device_status-response-fields). |
| 15 | n/a | n/a | ❓ | Unused/unknown. Not in the free-sleep or jmew command tables. [8rp](https://github.com/Schluggi/8rp/blob/main/docs/commands.md) lists it without a name and says free-sleep's description of it as `ALARM_CLEAR` is wrong. |
| 16 | `ALARM_CLEAR` | none | ✅ | Upstream free-sleep uses this to stop an active alarm vibration. Nightstand doesn't send it. Other projects send a side argument, and a Pod 3 report says it does not stop a running alarm, see [alarms on other Pods](#alarms-on-other-pods). |
| 17 | `STOP_PRIME` / `ALARM_SOLO` (disputed) | unverified | 📖 unverified, ❌ cancellation on my Pod 5 | Nightstand 3.6.1 removed it. See [command 17](#command-17). |

### Command 17

Two meanings are published, and neither is confirmed here:

- 📖 `STOP_PRIME`, in
  [8rp](https://github.com/Schluggi/8rp/blob/main/docs/commands.md), as
  Nightstand used to call it.
- 📖 `ALARM_SOLO`, a whole-bed alarm, in
  [upstream free-sleep's commented command table](https://github.com/throwaway31265/free-sleep/blob/e5172139874a274d1ced12c8da052ab2cbaa286d/server/src/8sleep/deviceApi.ts#L23)
  and
  [seanpassino/free-sleep](https://github.com/seanpassino/free-sleep/commit/50580edff36e6a632f7d29ec4b8c69ceb3b62c93).

❌ On my Pod 5, sending it before and after priming was confirmed active left
`isPriming` true for 5+ minutes with no visible effect.
[Nightstand 3.6.1 removed it from the command table and API](https://github.com/LTimothy/nightstand/commit/3c394e10b55bf20c9ac1fb10274070c08bf06bd0);
do not add a cancellation action without a positive hardware test.

### Alarm duration and ramp

Alarm duration (`du`) is in seconds.

📖 A
[published RAW sample](https://github.com/davidsilva2841/8sleep_biometrics/commit/0dd440b7483b984d18b65f163d7041460a3a38c8)
logs `dur 179` at the hub and `dur 179000 ms` at the sensor, followed by
`ramp power to 10` for `rise` (pattern 255 in that sample). The sample's Pod
model is not stated; it does not establish a ramp rate or that `rise` works on
every generation. A separate Pod 3 report is under
[alarms on other Pods](#alarms-on-other-pods).

### Temperature levels and reported targets

- **The formula.** Nightstand's `82.5 + (level/100) * 27.5` is a legacy
  convention for saved Fahrenheit values and outgoing level commands, not a
  verified firmware temperature scale.
- **The target labels.** The optional target labels on a Pod 5 relabel those
  stops with the curve; nothing stored or sent changes.
- **The reported target.** `frzTherm.target` reports the thermostat target in
  Celsius, separately from measured water or mattress temperature.

Offline RAW captures from my Pod 5 hold 33 target-setting log entries with
these 14 distinct pairs. They don't cover other generations or firmware
versions.

| Firmware level | Logged target °C | Occurrences |
|---:|---:|---:|
| -100 | 10.00 | 1 |
| -71 | 18.48 | 1 |
| -60 | 19.80 | 1 |
| -49 | 21.12 | 3 |
| -42 | 21.96 | 1 |
| -38 | 22.44 | 2 |
| -31 | 23.28 | 2 |
| -27 | 23.76 | 2 |
| -24 | 24.12 | 3 |
| -20 | 24.60 | 1 |
| -16 | 25.08 | 8 |
| -9 | 25.92 | 2 |
| 2 | 27.36 | 2 |
| 27 | 31.86 | 4 |

- **Fit.** The eleven sampled levels from -71 through -9 fit
  `27 + 0.12 * level` °C; the two positive sampled levels fit
  `27 + 0.18 * level` °C. Interpolation, the breakpoint and the cold-end
  transition remain inferred.
- **Not covered.** My Pod 5 logs do not cover levels -99 to -72 or above 27.
  For those, the optional target labels use the five points below, and
  commands still use the legacy formula.
- **Difference.** At -100 the observed target is 50°F, while the legacy
  display shows 55°F. The worst observed difference is 5°F; the whole-range
  error is unknown.

The target labels interpolate linearly between these points:

| Firmware level | Target °C | Source |
|---:|---:|---|
| -100 | 10 | My Pod 5 logs and two other Pod 5s |
| -99 | 15.12 | The 0.12 °C per level slope below 0 measured by [seanpassino](https://github.com/seanpassino), which my Pod 5 entries from -71 to -9 fit |
| 0 | 27 | seanpassino's [commit daeee8c](https://github.com/seanpassino/free-sleep/commit/daeee8c) and [jalen-cheng](https://github.com/jalen-cheng)'s upstream [pull request](https://github.com/throwaway31265/free-sleep/pull/72); my Pod 5 entries fit up to level 27 |
| 50 | 36 | The same two sources |
| 100 | 42 | The same two sources |

"Currently at" is labelled from the raw level through the same points.
Whether the current level follows the target curve is not yet checked.

Telemetry corroborates targets through level 2, except that -60 reports
19.790001°C rather than the logged 19.80°C. Its cause is unknown. All four
level-27 logs occur during startup and subsequent thermostats are disabled,
so 31.86°C is a logged conversion, not a confirmed active target.

<a id="priming-cancellation"></a>

### `PRIME` / priming cancellation on the tested Pod 5

Cancellation has not been demonstrated:

- On my Pod 5, [command 17](#command-17) (`STOP_PRIME` per 8rp) had no
  observable effect. Its removal in 3.6.1 does not establish its meaning.
- `opensleep`'s lower-level protocol notes (direct STM32 serial, Pod 3)
  list one prime command and no stop/cancel variant.
- `ninesleep` sends `13\n\n` with no argument; a code comment there only
  speculates about one.

On the tested Pod 5, "Prime now" and daily priming run to completion. Other
models and firmware may behave differently. Open a PR if you find a working
cancel command.

### Alarm commands on a Pod 5

Checked by hand on a Pod 5:

**What the firmware accepts**

- `SET_ALARM` (2) with `{side, pow, patt, pcnt}` had no effect.
- The alarm `pi` field accepts only `double` and `rise`. Any other text is
  logged as invalid and rings `double`; a number is dropped. The hub's own
  500 ms haptic (pattern 7) cannot be reached this way.

**Timing**

- A 1 s alarm was not felt at any power, and `double` takes over a second to
  start.
- The firmware counts an alarm's duration from its `tt`: a 10 s alarm whose
  `tt` was 1 s old ran 9000 ms. Nightstand sets `tt` when the command is
  sent.
- A second alarm command sent 2 s into a 3 s alarm on the same side is
  logged but not started. One sent 3, 3.5 or 4 s after it started rings
  normally. Nightstand holds that side's alarm command for 4 s after its
  confirmation buzz.
- A dismissal (a 1 s, power 1 replacement alarm) is logged as off with no
  start, and an alarm sent 0.5 s after it starts normally.

**Sides and feel**

- An alarm on one side does not stop an alarm command for the other side:
  a left alarm sent 1 s into a right alarm started.
- An alarm rings on a side that is off, and the side stays off. A one-time
  alarm saved for a side that is off rang its full 30 s.
- A 30 s `double` alarm at power 100 feels like it builds up over the run,
  though the firmware logs a flat power and pattern 0.
- The other side faintly feels a full power pulse.

**Taps**

- The hub counts a fast triple press as 4 and counts doubles exactly.
- Nightstand's `/api/deviceStatus` does not expose the tap counters, so a
  center press is read from the logs, 3 to 25 s after the press.

### `DEVICE_STATUS` response fields

Response is newline-delimited `key = value` text, values as strings.

| Field | Meaning | Status |
|---|---|---|
| `tgHeatLevelL` / `tgHeatLevelR` | Target heat level, -100..100 | ✅ |
| `heatLevelL` / `heatLevelR` | Current heat level, -100..100: **the hub sensor's water temp near the heating element, not a bed-surface reading.** See [pump stall](#pump-stall-can-make-heatlevel-lie). | ✅ |
| `heatTimeL` / `heatTimeR` | Seconds remaining until this side auto-shuts-off | ✅ |
| `sensorLabel` | Hardware revision string for the cover sensor; free-sleep parses the 3rd `-`-delimited segment to guess Pod generation (`J00+`→Pod 5, `I00+`→Pod 4, `H00+`→Pod 3) | ❓ Unconfirmed thresholds, see [hardware generation detection](#hardware-generation-detection). |
| `waterLevel` | `"true"`/`"false"`: whether the reservoir has enough water | ✅ |
| `priming` | `"true"`/`"false"`: whether a priming cycle is active | ✅ |
| `settings` | Hex-encoded CBOR blob: `gl`/`gr` (left/right piezo gains), `lb` (LED brightness) | ✅ On my Pod 5, `{v: 1, gl: 400, gr: 400, lb: 4}` accompanied a firmware log `[sampling] req gain 400 400`. |
| `doubleTap` / `tripleTap` / `quadTap` | JSON string `{l, r, s}`: unix timestamp (or `0`) of the last tap gesture per side/sensor. free-sleep uses `quadTap` to cycle the adjustable-base preset. | ✅ |
| `dismissAlarm` | JSON object keyed by `l` and `r`, with numeric values that upstream free-sleep treats as dismissal timestamps. See [alarm dismissals](#alarm-dismissals). | ✅ on my Pod 5; timestamp units unverified |

### Alarm dismissals

On the tested Pod 5, a double or triple tap during an alarm stops it in the
firmware, regardless of the tap settings. The tap counters don't report the
gesture, so the alarm tap action cannot snooze it.

Nightstand reads the dismissal from `dismissAlarm` instead, without sending a
command:

- It baselines each alarm on its first valid status after starting. The first
  valid sample after reconnecting can only raise that alarm's high-water mark.
- Only a later value strictly above the highest seen for that alarm across all
  connections clears that side's ringing record. Decreases and restored
  historical values do not dismiss it.
- Missing or malformed values and the unmapped `s` channel are ignored.

✅ On my Pod 5 the value rose after a double tap stopped a Nightstand alarm,
and Nightstand cleared its ringing state. Timestamp units remain unverified.
There is no verified firmware ringing flag in these status fields. Reading
adapted from the
[upstream monitor](https://github.com/throwaway31265/free-sleep/blob/a35972d839a68a1a7a78c57085edf7a5a4be314d/server/src/8sleep/frankenMonitor.ts#L350).

## RAW biometrics stream record types

The Pod firmware writes piezo, capacitance and health telemetry as CBOR
records to `/persistent/*.RAW`, or to `/run/nightstand-raw` while Keep raw
sensor data in memory is on.

The RAW archiver (from [jmew/free-sleep](https://github.com/jmew/free-sleep))
hardlinks the files on flash into `/persistent/free-sleep-data/raw-archive/`
before the firmware's rolling buffer truncates them. The code that reads them
is `biometrics/load_raw_files.py` and `biometrics/stream/stream.py`.

| `type` | Contents | Consumed by free-sleep? |
|---|---|---|
| `piezo-dual` | Raw piezo sensor waveform, both sides | ✅ yes: core presence/vitals signal |
| `capSense` (Pod 3, possibly some Pod 5, and a Pod 4 hub with a Pod 5 cover) / `capSense2` (Pod 5 newer cover; a Pod 4 cover not confirmed) | Capacitance sensor readings; Pod 5's `capSense2` shape is normalized to the legacy `capSense` fields (`out`/`cen`/`in`) | ✅ yes |
| `bedTemp` (Pod 3, v1 integer centidegrees; also a Pod 4 hub with a Pod 5 cover) / `bedTemp2` (Pod 4/5, float °C, `temps[]` array) | Bed-surface temperature sensors. On my Pod 5, `bedTemp2` has `{version: 1, mcu, left: {amb, hu, board, temps: [four values]}, right: {...}}`; `-327.68` marks a missing reading, including in `temps`, `amb` and `hu`. | `bedTemp` yes; `bedTemp2` surface temperatures are saved in the temperature history, which the app does not show yet |
| `frzTemp` | `{amb, hs, left, right}`: ambient, heatsink, and per-side hub sensor temps in centidegrees C | ✅ yes: feeds `sensorTemps` in `/api/deviceStatus` and the temperature history |
| `frzHealth` | `{left, right, fan}`, each side `{tec: {current}, pump: {mode, rpm, water}, temps: {flowrate}}`: see [pump/thermal telemetry](#pumpthermal-telemetry-frzhealth). A [Pod 3](#pump-telemetry-on-a-pod-3) sent other pump fields, and [not every firmware](#a-pod-4-hub-with-a-pod-5-cover) writes `frzHealth` | ✅ yes: pump-stall detection and pump-speed checks for the newer vitals estimators |
| `frzTherm` | `{version: 1, left, right}`, each `{target, power, valid, enabled}` on my Pod 5; target is Celsius, and negative power was observed while cooling | ✅ decoded from offline captures on my Pod 5; optional target readout and cooling diagnostics |
| `log` | `{type, ts, level, msg}`, firmware's internal messages, including [Pod 5 cover button presses](#cover-buttons-on-a-pod-5). Several log records can share one RAW envelope's `data` payload. | ✅ observed on my Pod 5; optional allowlisted health feed and dismissal diagnostics; no raw text sent to clients |
| `buttonEvent` | `{type, ts, left/right: {top/bottom: count}}`, the temperature buttons via the TCA8418 keypad | ✅ on my Pod 5, five right-side events (three `top: 1`, two `bottom: 1`), alongside `[tca8418R]` logs; optional diagnostics |
| `tap-gesture` | `{type, ts, side, taps}` | Optional diagnostics only. 📖 [Reported by dallonby on a Pod 3 hub with a Pod 4 cover](https://github.com/throwaway31265/free-sleep/pull/30), which reports no taps in `DEVICE_STATUS`; not seen on my Pod 5 |

### Notes on these records

These Pod 5 shapes are observations from my offline RAW captures.

- **Several `log` records in one envelope.** One contained 14; decoding only
  the first CBOR object would miss the others. The public
  [RAW samples](https://github.com/davidsilva2841/8sleep_biometrics/commit/0dd440b7483b984d18b65f163d7041460a3a38c8)
  also show `log` fields.
- **`buttonEvent` is not a tap gesture.** The records identify top and bottom
  buttons. Four accompanied `temp_up`/`temp_down` logs; the fifth accompanied
  `off | off`, so a button record alone does not prove a temperature change.
  dallonby's
  [tap reader](https://github.com/dallonby/free-sleep/commit/514086f96919699230227b74d8872c60aa743892)
  documents the separate `tap-gesture` shape.
- **`capSense2` stuck at -1.** On my Pod 5, the right side once read -1 on all
  eight values for hours while the other side kept reporting. The firmware's
  `[capR]` log lines read the same, that side's cover buttons stopped, and
  restarting `frank` brought it back. Normal captures show such runs for a few
  seconds at most.

### Cover buttons on a Pod 5

On my Pod 5:

- **A plus click** on the right side logs `[tca8418R] gpi press 97` and
  `gpi release 97`, followed by `[TTC] right top button clicked 1 times` and
  `[buttons] enc {id:0,clicks:1}`, then `[thermostat] temp_up right -24->-14`.
  Two quick clicks report `clicks:2` and "clicked 2 times".
- **The firmware changes the target itself** by 10 levels per click, so the
  buttons already work without Nightstand. The hub steps from its own last
  target, not from a target Nightstand wrote.
- **Plus and minus also reach `DEVICE_STATUS`** as a triple and a double tap, so
  Nightstand's tap action runs as well; Nightstand steps from the target
  before the firmware's change and replaces it.
- **A logo click** is logged as `[TTC] left middle button clicked 1 times` and
  changes no target and no tap counter; the firmware uses it only to stop an
  alarm.
- **A center double press** does tick the `quadTap` counter and shows in the
  log 3 to 10 s after the press, while a single press waits for the regular 15
  to 25 s batch.
- **A stray press** is logged every five minutes: `gpi press 105` with
  `invalid gpi->row 105->255`.

A Pod 4 hub with a Pod 5 cover logs `[TTC] ignoring N short clicks` for plus
and minus instead; see [that combination](#a-pod-4-hub-with-a-pod-5-cover).

### Pump/thermal telemetry (`frzHealth`)

Decoded `frzHealth` example from my Pod 5, with the timestamp replaced:

```python
{'type': 'frzHealth', 'ts': 0, 'version': 1,
 'left':  {'tec': {'current': 11.99}, 'pump': {'mode': 'pwm', 'rpm': 1928, 'water': True}, 'temps': {'flowrate': 24.94}},
 'right': {'tec': {'current': 7.86},  'pump': {'mode': 'pwm', 'rpm': 2000, 'water': True}, 'temps': {'flowrate': 24.63}},
 'fan': {'top': {'rpm': 414}, 'bottom': {'rpm': 318}}}
```

- `pump.rpm`: about 1900 to 2000 on this pod while the pump runs, and 0 when
  it is off, with nothing seen in between; sleepypod/core's ADR 0022 found the
  same.
- `temps.flowrate`: **a water temperature in °C, despite the name.** It stays
  near 25°C whether or not the pump turns. sleepypod/core's ADR 0022 worked
  this out, and this pod's data agrees. Stall detection therefore ignores it
  and uses `tec.current` with `pump.rpm` and `pump.water`. The ADR also
  suggests it as a way to spot a clog.
- `tec.current`: reported current in amps. In one capture on my Pod 5 it
  stayed at 10.7213 A left and 11.5162 A right with both running and stopped
  pumps. By itself it cannot show that a side is heating or cooling; correlate
  it with thermostat and pump state.
- `pump.water`: boolean, appears to be the firmware's own water-flow-sensed
  flag.
- Frame cadence observed: ~1 every 10 seconds.

### Pump-stall can make `heatLevel` lie

The water temperature in `heatLevelL`/`heatLevelR` (`DEVICE_STATUS`) and in
`frzTemp`'s `left`/`right` is measured inside the hub, beside the
heating/cooling element. When the pump stops but the element stays powered,
the still water heats up, so the reading can climb far from the bed's real
temperature.

sleepypod/core's ADR 0022 gives this as the likely cause of a free-sleep
user's report: a side read 102°F overnight with the setpoint at 84°F, until a
power cycle.

Nightstand v3.0.0+ watches `frzHealth` for this and shows it in Settings > Pod
and diagnostics > System status as "Pump health":

- **A stall** is the TEC actively drawing current with pump RPM near zero or
  `water: false`, sustained for a dwell window.
- **Detection only.** There is no automatic power-off.
- **A side whose frames have never carried `rpm`**, as on one Pod 3, is
  checked only for `water: false`, and otherwise reads as not checked.
- **Once a side has reported `rpm`** since the service started, a frame
  without it counts toward a stall. After a restart, a side that sends no
  `rpm` reads as not checked until it does.

## Adjustable base (BLE)

The adjustable base is controlled over Bluetooth LE via `bluetoothctl`, not
`dac.sock`. I have not verified base control on a physical base.

`server/src/8sleep/trimixBaseControl.ts` is the source of truth for the packet
format (20-byte frames, `0xff 0xff 0xff 0xff` header, a 2-byte checksum) and
has inline documentation.

The driver and angle maps came from [Geczy/free-sleep](https://github.com/Geczy/free-sleep/commit/74d6439c0fffbd634e3b84ec054cb52d741eddab)
([angle maps](https://github.com/Geczy/free-sleep/commit/fccb7916fbf3f8f1e0da4324de57bdf1a1fe12a4));
the [preset integration](https://github.com/Geczy/free-sleep/commit/c17cb0866489889b2230f698e99eb74184c15623)
includes the HTTP route, app API client and four-tap base action.

## Hardware generation detection

❓ The thresholds are unconfirmed, and public sources conflict:

| Source | Pod 5 cover | Pod 5 hub |
| --- | --- | --- |
| Nightstand, [`loadDeviceStatus.ts`](https://github.com/LTimothy/nightstand/blob/dbc024b00d79d0f79e6c8f8bf9f2a740c2e38333/server/src/8sleep/loadDeviceStatus.ts) (`detectCoverVersion`, `detectHubVersion`) | `J00` up to, not including, `K00` | `G43` up to, not including, `I00` |
| 📖 [Geczy's hardware page](https://github.com/Geczy/free-sleep/commit/39e2b25e631299e26a175f375b7914336e364b80) | `J50` and up | `G40` and up |

- **Reported so far.** Pod 5 hubs have reported G43, G45 and G55, and Pod 5
  covers J55. The boundary between Pod 4 and Pod 5 hubs is not known.
- **Geczy's evidence.** Its comments cite a `J55` Pod 5 cover, an `I14` Pod 4
  cover and one user's `G43` Pod 5 hub, which do not confirm the boundaries
  either.
- **Unknown revisions.** In Nightstand a revision must be one capital letter
  and two digits. One at or past the upper bound, or in another form, reads as
  unknown, so a newer generation is left alone until someone checks one.
- **The hardware watchdog** uses the same hub range with the MT8365 watchdog
  driver. It was checked on one Pod 5 hub, not yet on others.

Pod owners can help by sharing the hub and cover model and hardware-revision
segments from their labels, with serial numbers omitted.

<a id="other-pod-generations"></a>

## Other Pod generations

These notes come from other owners and projects. I haven't verified them.

[Alarms](#alarms-on-other-pods) ·
[Settings and sensor formats](#settings-and-sensor-formats) ·
[Pod 4 hub with a Pod 5 cover](#a-pod-4-hub-with-a-pod-5-cover) ·
[Pump telemetry on a Pod 3](#pump-telemetry-on-a-pod-3) ·
[Firmware files, resets and boot slots](#firmware-files-resets-and-boot-slots) ·
[Reported hardware](#reported-hardware)

### Alarms on other Pods

- 📖 **Alarm pattern**, by model:
  - Pod 3 firmware accepts only `double`: with `rise` it answers with an error
    code and does not vibrate
    ([throwaway31265/free-sleep#55](https://github.com/throwaway31265/free-sleep/issues/55)).
  - Pod 4 firmware logs an invalid pattern and falls back to `double`
    ([jmakes/free-sleep](https://github.com/jmakes/free-sleep/commit/9be14cdb)).
  - On a Pod 5, sleepypod's notes say the two patterns feel the same
    ([sleepypod alarms notes](https://github.com/sleepypod/core/blob/dev/docs/hardware/alarms.md)).
  - Nightstand sends the chosen pattern, and the app offers "Builds up", only
    when both hub and cover are reported as Pod 5. It sends `double` for
    mixed, older or unknown hardware. Saved schedules keep accepting `rise`.
- 📖 **Alarm intensity ramp.** On the Pod 3 in
  [free-sleep#55](https://github.com/throwaway31265/free-sleep/issues/55),
  intensity was reported as a ceiling: power starts at 10 and rises on roughly
  an eight-second cadence, reaching about 37 after two minutes. That Pod 3
  rejects `rise`. Neither this nor the `rise` sample above establishes the
  ramp rate on my Pod 5.
- 📖 **Stopping a running alarm.** On a Pod 3, `ALARM_CLEAR` with the
  argument `empty` produced no firmware log line and the alarm ran its full
  length; re-sending `ALARM_LEFT`/`ALARM_RIGHT` with a duration of 1 second
  replaced the running alarm and stopped it
  ([throwaway31265/free-sleep#54](https://github.com/throwaway31265/free-sleep/issues/54)).
  sleepypod sends `ALARM_CLEAR` with `0` (left) or `1` (right) on a Pod 5
  and notes that a clear sent within about 100 ms of the start cancels the
  alarm before it is felt. Whether the side argument works on a Pod 3 has
  not been tested.

**How Nightstand dismisses.** It replaces a tracked ringing alarm with a
one-second one on that side, without an unscoped clear. Dismissing an idle
side sends no alarm command.

This still needs physical confirmation on Pod 4 and Pod 5; mocked command
tests do not show that the replacement stops the alarm or leaves the partner
alone. Still to check:

- each side ringing alone (one side has been seen once on a Pod 5; see
  [TESTING.md](TESTING.md#known-gaps))
- both sides ringing, with dismissal in each direction
- dismissal of an idle side
- an alarm after a dismissal, with the partner side still ringing

### Settings and sensor formats

- 📖 **`SET_SETTINGS` keys.** The firmware reads only the two-letter keys
  `v`, `gl`, `gr` and `lb`, and a write changes only the keys it contains
  (sleepypod, Pod 5,
  [sleepypod/core#607](https://github.com/sleepypod/core/pull/607)).
  On a Pod 3, [ninesleep](https://github.com/bobobo1618/ninesleep) sets
  the light by sending `lb` on its own. opensleep describes the
  Pod 3 light as an I2C LED driver that other firmware processes also
  write to
  ([opensleep background](https://github.com/LiamSnow/opensleep/blob/main/BACKGROUND.md)),
  so a brightness write may be overridden. Reading `settings` back from
  `DEVICE_STATUS` shows whether a write took.
- 📖 **Capacitance scale.** Pod 3 `capSense` reports three integer channels
  per side, and someone getting into bed moves them by hundreds. Pod 5
  `capSense2` values move by about 5 to 20
  ([sleepypod sensor profiles](https://github.com/sleepypod/core/blob/dev/docs/hardware/sensor-profiles.md)).
  Nightstand's presence thresholds were checked against Pod 5 data only.
- 📖 **Which capacitance format.** sleepypod's notes tie `capSense2` to the
  newer Pod 5 cover and report one Pod 5 on newer firmware writing `capSense`
  ([sleepypod sensor profiles](https://github.com/sleepypod/core/blob/main/docs/hardware/sensor-profiles.md),
  [NATS frame notes](https://github.com/sleepypod/core/blob/main/docs/nats-frame-readers.md)).
  I have not found a published Pod 4 cover capture of either. Nightstand
  therefore reads the format from the records. On `capSense` its new sleep
  tracking starts from sleepypod's `capSense` entry level of 300 counts
  ([sleepypod sleep detector](https://github.com/sleepypod/core/blob/main/docs/sleep-detector.md))
  and then learns each side's own level.
- 📖 **Mixed hub and cover.** dallonby reports a Pod 3 hub with a Pod 4 cover:
  taps are absent from `DEVICE_STATUS`, while RAW contains `tap-gesture`
  records
  ([free-sleep#30](https://github.com/throwaway31265/free-sleep/pull/30)). The
  socket tap counters alone do not show whether that combination detects
  gestures.

### A Pod 4 hub with a Pod 5 cover

📖 These reports come from [2-X](https://github.com/2-X), with RAW records and
firmware log lines from that bed. The two fit together and run Nightstand.

- **How it reads.** `DEVICE_STATUS` reports the cover as a Pod 5 through
  `sensorLabel` and the hub as a Pod 4, so alarms go out as `double` and
  the model-gated features treat the bed as unchecked.
- **Record types.** `capSense` and `bedTemp`, not `capSense2` or `bedTemp2`.

Two host firmwares were reported on that hub, and they differ:

| | February 2025 host firmware | Newer host with Frozen 1.5.58 |
| --- | --- | --- |
| `capSense` and `bedTemp` records | Yes | Yes |
| `frzHealth` | None at all | About every 10 seconds, with the pumps reading about 1,900 to 2,000 rpm while circulating and 0 when off, as on the Pod 5 above |
| Long press on a button | Logged as `[buttons] top button held for 320ms (abort)`; does nothing | 500 ms is logged as `[buttons] long press top: 500ms` before the release, then `[TTC] temperature up gesture`, with a short vibration from the firmware |

📖 **Without `frzHealth`.** The February 2025 firmware writes `piezo-dual`,
`capSense`, `bedTemp`, `frzTemp` and `log` records. A scan of three RAW files
found 2,896 `capSense`, 1,447 `piezo-dual`, 145 `bedTemp`, 145 `frzTemp` and
55 `log` records, and the binary carries no `frzHealth` string. On a Pod
without `frzHealth`, pump health stays `not_started` and the newer vitals
estimators report the pump speed as unknown.

📖 **Cover buttons.** Each side has three buttons (plus, logo, minus) on a
TCA8418 keypad. A [Pod 5 hub](#cover-buttons-on-a-pod-5) handles short clicks
differently.

- **Logged presses.** The firmware logs every press and release to the RAW
  `log` records as `[tca8418R] gpi press 97` and `[tca8418R] gpi release 97`
  (`L` for the left side; codes 97, 98 and 99 are the plus, logo and minus
  buttons).
- **A short click on plus or minus** is logged as
  `[TTC] ignoring N short clicks` and does nothing: it changes no tap counter
  and no temperature.
- **On the newer host firmware, gestures reach `DEVICE_STATUS`** through the
  tap counters: a long press on plus as `tripleTap`, a short click on the logo
  as `quadTap`, and a long press on minus presumably as `doubleTap`.
- **The firmware changes no target itself;** the step comes from Nightstand's
  tap action. With the default actions, long presses step by the tap amounts
  and the logo button tries to move an adjustable base, which fails harmlessly
  when none is paired.
- **Delay.** The firmware batches about a minute of `log` records into one RAW
  chunk, so a press can be 15 to 25 seconds old before it is readable; in one
  archive 3 of 93 presses were older than 15 seconds.

### Pump telemetry on a Pod 3

📖 One Pod 3's `frzHealth` frames, read in December 2026, carry `tec.current`
but no pump `rpm` and no `water` flag. The pump reports the voltage it is
driven at and the current it draws instead, with `mode` set to `voltage`. A
decoded frame, with the timestamp replaced and values rounded:

```python
{'type': 'frzHealth', 'ts': 0, 'version': 1,
 'left':  {'tec': {'current': 11.35}, 'pump': {'mode': 'voltage', 'voltage': 1.62, 'current': 0.26}, 'temps': {'flowrate': 0.0}},
 'right': {'tec': {'current': 11.25}, 'pump': {'mode': 'voltage', 'voltage': 1.37, 'current': 0.20}, 'temps': {'flowrate': 0.0}},
 'fan': {'top': {'rpm': 570}, 'bottom': {'rpm': 780}}}
```

Across two hours of frames:

| Field | Pump running | Pump stopped |
| --- | --- | --- |
| Pump voltage | about 1.4 to 1.6 V | 0 V |
| Pump current | 0.20 to 0.26 A | about 0.01 to 0.02 A |
| `tec.current` | about 11.3 A | about 11.3 A, and -1.0 in many frames |
| `temps.flowrate` | 0.0 | 0.0 |

Nightstand doesn't check a pump like this one for a stall, and its pump health
reads "Not checked". Whether the pump current drops when a driven pump stalls
has not been measured. Other Pod 3 units and firmware versions haven't been
checked.

### Firmware files, resets and boot slots

- 📖 **Files the firmware keeps in `/persistent`.** Pod 3 firmware reads
  `frozen.heartbeat` relative to its working directory; moving it made the
  firmware reload every 30 seconds and leak file descriptors
  ([sleepypod/core#690](https://github.com/sleepypod/core/issues/690)).
  Leave `SEQNO.RAW`, `frozen.heartbeat`, `alarm.cbr` and `uptime.log` in
  place when cleaning up RAW files.
- 📖 **Firmware without RAW files.** Firmware from about April 2026 writes
  sensor data to a NATS JetStream stream and creates no `.RAW` files
  ([sleepypod ADR 0018](https://github.com/sleepypod/core/blob/dev/docs/adr/0018-tmpfs-raw-frames.md)).
- 📖 **Reset completion.** A Pod 4 owner reported that powering off while
  the reset light still blinked green left `/extlinux/extlinux.conf`
  unreadable. Wait for the light to blink blue (pairing mode) before
  powering off after a firmware reset
  ([free-sleep#12](https://github.com/throwaway31265/free-sleep/issues/12#issuecomment-2902456458)).
- 📖 **Boot slot after reinstall.** A user who still saw `current_slot=b`
  after reinstalling the firmware reported that `setenv current_slot a`,
  then `saveenv`, then `reset` allowed installation to continue
  ([free-sleep#45](https://github.com/throwaway31265/free-sleep/issues/45#issuecomment-4058193796)).
  This persists the slot choice and boots whatever is in slot `a`; it is
  a user report, not a verified recovery procedure here.

### Reported hardware

Reported by users, not verified here:

- Pod 3 with sensor firmware 3.0.5 and Frozen firmware 1.1.40
  ([caseyWebb, #55](https://github.com/throwaway31265/free-sleep/issues/55)).
- Pod 3 without an SD card, running firmware
  `444c5a9ee7c7092120ec19a12ed964b6f7865a41` and NATS JetStream instead of
  RAW files ([jfrykman, #58](https://github.com/throwaway31265/free-sleep/pull/58)).
- Pod 3 hub with a Pod 4 cover
  ([dallonby, #30](https://github.com/throwaway31265/free-sleep/pull/30)).
- Pod 4 installed through serial
  ([shiftforce240, #12](https://github.com/throwaway31265/free-sleep/issues/12)).
- A pictured newer Pod 5 Core control-board revision, with a maintainer
  reply saying it worked
  ([simonepsp, #33](https://github.com/throwaway31265/free-sleep/issues/33),
  [reply](https://github.com/throwaway31265/free-sleep/issues/33#issuecomment-3659260445)).

## Credits & sources

- [Schluggi/8rp](https://github.com/Schluggi/8rp), `dac.sock` command
  table and `DEVICE_STATUS` field names.
- [sleepypod/core](https://github.com/sleepypod/core), pump-stall failure
  mode and the `flowrate`-is-temperature correction (their ADR 0022),
  `frzHealth`/`frzTherm` wire shapes, and the Pod 5 alarm, `SET_SETTINGS`,
  capacitance, `/persistent` and RAW-less firmware notes under
  [other Pod generations](#other-pod-generations).
- [LiamSnow/opensleep](https://github.com/LiamSnow/opensleep), lower-level
  STM32 serial protocol (Pod 3 hardware; not confirmed to match Pod 5) and
  the Pod 3 light driver notes.
- [bobobo1618/ninesleep](https://github.com/bobobo1618/ninesleep), cross-
  checked `dac.sock` client implementation.
- [caseyWebb](https://github.com/caseyWebb), Pod 3 alarm findings in
  throwaway31265/free-sleep#54 and #55.
- [jmakes/free-sleep](https://github.com/jmakes/free-sleep), Pod 4 alarm
  pattern behavior.
- [2-X](https://github.com/2-X), the Pod 4 hub with a Pod 5 cover notes:
  record formats, `frzHealth` by host firmware, and the cover buttons.
- [Ali-Al1](https://github.com/LTimothy/nightstand/pull/18), Pod 3
  `frzHealth` frames without pump `rpm`.
- [Geczy/free-sleep](https://github.com/Geczy/free-sleep/commit/39e2b25e631299e26a175f375b7914336e364b80),
  conflicting hardware-generation thresholds and the base-control work
  linked above.
- [davidsilva2841/8sleep_biometrics](https://github.com/davidsilva2841/8sleep_biometrics/commit/0dd440b7483b984d18b65f163d7041460a3a38c8),
  published RAW log samples, alarm duration and initial ramp power.
- [dallonby](https://github.com/throwaway31265/free-sleep/pull/30), mixed
  Pod 3 hub/Pod 4 cover tap reports and the `tap-gesture` reader.
- [shiftforce240](https://github.com/throwaway31265/free-sleep/issues/12)
  and [Ejwittig](https://github.com/throwaway31265/free-sleep/issues/45),
  reset completion and boot-slot reports.
- [jmew/free-sleep](https://github.com/jmew/free-sleep/commit/3ffaa0d), the
  RAW-file archive that keeps overnight data past the firmware's rolling
  buffer.

Add new findings here with a source and a verification status.
