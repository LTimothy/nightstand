# API reference

For anyone writing a script, an integration or a client for Nightstand. The
server listens on port 3000 and serves a REST API under `/api/` and a
WebSocket at `/ws/events`.

For Home Assistant, Homebridge and scripts, start with
[Integrations](../docs/INTEGRATIONS.md), including the differences from
upstream free-sleep and the Homebridge keepAlive setting.

> [!CAUTION]
> There is no login. A device that can reach the Pod, locally or over
> Tailscale, can control it and read its data. Use a trusted network, do not
> port-forward this API to the public internet, and restrict remote access.

[Route index](#route-index) · [Who can connect](#who-can-connect) ·
[Requests and errors](#requests-and-errors) ·
[WebSocket](#websocket-wsevents)

## Route index

### Control the bed

| Route | What it does |
| --- | --- |
| [`GET /api/deviceStatus`](#apidevicestatus) | Current state of the bed |
| [`POST /api/deviceStatus`](#apidevicestatus) | Temperature, power, stop an alarm, prime |
| [`POST /api/alarm`](#apialarm) | Start the vibration alarm now |
| [`POST /api/alarm/snooze`](#apialarmsnooze) | Snooze a ringing alarm |
| [`GET /api/alarms/next`](#apialarmsnext) | Each side's next scheduled alarm |
| [`GET /api/alarms/missed`](#apialarmsmissed) | Alarms that were due but did not ring |
| [`POST /api/alarms/missed/dismiss`](#post-apialarmsmisseddismiss) | Remove missed alarms from the list |
| [`GET /api/base-control`](#get-apibase-control) | Adjustable base status |
| [`POST /api/base-control`](#post-apibase-control) | Move the base to a position |
| [`POST /api/base-control/preset`](#post-apibase-controlpreset) | Move the base to a preset |
| [`POST /api/base-control/stop`](#post-apibase-controlstop) | Stop the base |
| [`POST /api/execute`](#apiexecute) | Send one raw hardware command |

### Settings and schedules

| Route | What it does |
| --- | --- |
| [`GET`, `POST /api/settings`](#apisettings) | Settings, feature flags, one-time alarms, pauses, tap gestures |
| [`GET /api/settings/swap-count`](#apisettingsswap-count) | How many times the sides were swapped |
| [`POST /api/settings/swap-sides`](#apisettingsswap-sides) | Swap the two sides |
| [`GET`, `POST /api/schedules`](#apischedules) | The weekly schedule |
| [`GET /api/rhythms`](#get-apirhythms) | Rhythms, and whether they are on |
| [`POST /api/rhythms`](#post-apirhythms) | Save one or both sides' rhythms |
| [`GET /api/rhythms/sleeps`](#get-apirhythmssleeps) | Planned sleeps in a window |
| [`GET /api/rhythms/live`](#get-apirhythmslive) | The Smart Schedule night running now |
| [`GET /api/rhythms/suggestions`](#get-apirhythmssuggestions) | Suggestions from your changes |
| [`POST /api/rhythms/suggestions/dismiss`](#post-apirhythmssuggestionsdismiss) | Hide suggestions |
| [`POST /api/rhythms/suggestions/undo`](#post-apirhythmssuggestionsundo) | Undo an automatic add |
| [`POST /api/rhythms/suggestions/restore`](#post-apirhythmssuggestionsrestore) | Bring hidden suggestions back |
| [`POST /api/rhythms/suggestions/exclude`](#post-apirhythmssuggestionsexclude) | Leave a night out of the count |
| [`POST /api/rhythms/suggestions/forget`](#post-apirhythmssuggestionsforget) | Delete all notes |
| [`POST /api/rhythms/enable`](#post-apirhythmsenable) | Turn Rhythms on |
| [`POST /api/rhythms/disable`](#post-apirhythmsdisable) | Turn Rhythms off |

### Sleep data

| Route | What it does |
| --- | --- |
| [`GET /api/metrics/sleep`](#apimetricssleep) | Sleep records |
| [`PUT /api/metrics/sleep/:id`](#put-apimetricssleepid) | Edit a sleep record |
| [`DELETE /api/metrics/sleep/:id`](#delete-apimetricssleepid) | Remove a sleep record |
| [`GET /api/metrics/vitals`](#apimetricsvitals) | Vitals, about one row a minute |
| [`GET /api/metrics/vitals/summary`](#apimetricsvitalssummary) | Vitals averages over a range |
| [`GET /api/metrics/movement`](#apimetricsmovement) | Movement totals |
| [`GET`, `POST /api/metrics/presence`](#apimetricspresence) | Who is in bed |
| [`GET /api/metrics/sleep-stages`](#apimetricssleep-stages) | Sleep stages (not shown in the app) |
| [`GET /api/metrics/sleep-score`](#apimetricssleep-score) | Sleep score (not shown in the app) |
| [`GET /api/calibration`](#apicalibration) | Capacitance calibration state |

### The Pod and its services

| Route | What it does |
| --- | --- |
| [`GET /api/serverStatus`](#apiserverstatus) | State of each part of Nightstand |
| [`GET /api/serverStatus/alive`](#get-apiserverstatusalive) | Health check |
| [`GET`, `POST /api/services`](#apiservices) | The Biometrics switch and its jobs |
| [`GET`, `POST /api/services/firmware`](#apiservicesfirmware) | Firmware readings, tap export, cooling warnings |
| [`POST /api/jobs`](#apijobs) | Run a job now: analysis, calibration, reboot, update |
| [`GET /api/logs`](#get-apilogs) | List log files |
| [`GET /api/logs/:filename`](#get-apilogsfilename) | Stream a log file |
| [`GET /api/storage`](#apistorage) | Disk use and flash wear |
| [`GET /api/memory`](#apimemory) | Memory use |
| [`GET /api/metrics/server`](#apimetricsserver) | Server metrics for debugging |
| [`GET /api/rawInMemory`](#apirawinmemory) | Whether raw sensor data can be kept in memory |
| [`GET /api/otherSlot`](#apiotherslot) | Whether the other boot slot can be used |

### Versions and updates

| Route | What it does |
| --- | --- |
| [`GET /api/changelog`](#apichangelog) | The installed changelog |
| [`POST /api/update`](#post-apiupdate) | Start an update |
| [`GET /api/update/in-use`](#get-apiupdatein-use) | Whether the bed may be in use |
| [`GET /api/update/last-result`](#get-apiupdatelast-result) | How the last update, rollback or switch ended |
| [`GET /api/update/rollback-info`](#get-apiupdaterollback-info) | Whether a rollback is available |
| [`POST /api/update/rollback`](#post-apiupdaterollback) | Roll back to the previous version |
| [`POST /api/update/switch-to-upstream`](#post-apiupdateswitch-to-upstream) | Switch to upstream free-sleep |
| [`POST /api/update/revert-to-stock`](#post-apiupdaterevert-to-stock) | Old name of the route above |
| [`POST /api/update/prepare-to-stop`](#post-apiupdateprepare-to-stop) | Used by the Pod's own scripts |

## Who can connect

HTTP requests and WebSocket upgrades use the same filter. Neither check below
is authentication or protection from non-browser clients.

**Requests with an Origin header** are accepted from these HTTP(S) origins:

- exact loopback hosts (`localhost`, `127.0.0.1`, `[::1]`)
- single-label names, and names ending in `.local`, `.lan`, `.home.arpa` or
  `.internal`
- IPv4 addresses in the same /24 as one of the server's non-internal network
  interfaces
- a `.ts.net` name that matches the request's Host
- the one origin configured in `ALLOWED_ORIGIN`; `*` turns the filter off

An origin cannot contain credentials, a path, a query or a fragment. A
refused origin gets `403`.

**Requests without an Origin header** are checked by their Host instead, which
stops a page elsewhere reaching the Pod through a rebound DNS name. The Host
must be one of:

- an IP address
- one of the local names above
- a `.ts.net` name
- the host of `ALLOWED_ORIGIN`

Any other Host gets `403`: an HTTP request gets `Host is not allowed` in the
body, a WebSocket upgrade an empty response. A client that reaches the Pod by
another name, such as `eight-pod.fritz.box`, should use the Pod's IP address
instead, or put that name in `ALLOWED_ORIGIN`. That holds one address, so this
doesn't work while it holds a Tailscale name.

## Requests and errors

Request bodies and responses are JSON unless noted otherwise. A request that
takes no body, such as `POST /api/base-control/stop`, can be sent without one.

These answers can come from any route:

| Status | When |
| --- | --- |
| `400` | The body is not valid JSON, or a body for `/api/settings`, `/api/schedules` or `/api/services` has a key named `__proto__`, `constructor` or `prototype` |
| `403` | The [Origin or Host](#who-can-connect) is refused |
| `404` | Unknown path under `/api/`: `{ "error": { "message": "Not Found" } }` |
| `413` | The body is larger than 100 kB |
| `415` | A POST, PUT or PATCH has a body whose content type is not JSON |
| `500` | Other server errors, with a generic message; the details go to the server log |
| `503` | A command cannot reach the Pod's hardware: `{ "error": { "message": "..." } }` |

## `/api/deviceStatus`

### GET

Returns the current state of the bed. Returns `503` while Franken (the
hardware socket) is still connecting after a start, or if the Pod does not
answer in time.

#### Response

```json
{
  "left": {
    "currentTemperatureLevel": -43,
    "currentTemperatureF": 71,
    "targetTemperatureF": 64,
    "secondsRemaining": 0,
    "isOn": false,
    "isAlarmVibrating": false
  },
  "right": {
    "currentTemperatureLevel": -47,
    "currentTemperatureF": 70,
    "targetTemperatureF": 64,
    "secondsRemaining": 0,
    "isOn": false,
    "isAlarmVibrating": false
  },
  "coverVersion": "Pod 5",
  "hubVersion": "Pod 5",
  "freeSleep": {
    "version": "3.6.0",
    "branch": "main"
  },
  "waterLevel": "true",
  "isPriming": false,
  "settings": {
    "v": 1,
    "gainLeft": 400,
    "gainRight": 400,
    "ledBrightness": 0
  },
  "wifiStrength": 52,
  "sensorTemps": {
    "ambientC": 22.5,
    "ambientF": 73,
    "heatsinkC": 31.2,
    "leftC": 24.1,
    "rightC": 23.8,
    "lastUpdated": "2026-04-26T10:12:34Z"
  }
}
```

- `freeSleep` holds Nightstand's version and the branch it was built from.
  The name is kept so tools written for free-sleep keep working.
- `currentTemperatureF` and `currentTemperatureLevel` are left out while the
  Pod reports no current reading for that side.
- `wifiStrength` is NetworkManager's last reading, refreshed at most once
  a minute when this endpoint is called, and `0` when unknown or when the
  read fails. A reply can carry the previous reading. The WebSocket
  `device-status` payload repeats the last value and does not refresh it.
- `sensorTemps` is `null` until the biometrics service has reported an
  ambient temperature, and again once its last reading is more than 5
  minutes old. It is not available on every Pod.
- Each side can also carry `taps`, the count of double, triple and quad taps
  the firmware has seen. It is read only by the gesture monitor, so it
  appears in the WebSocket `device-status` payload, not in this response.

### POST

Changes the bed; send only the fields you want to change. Returns
`204 No Content` on success.

Returns `503` if the hardware connection is not back within 10 seconds or a
command gets no answer. What happens to a command that failed this way:

- From this route or `/api/execute`, it is dropped, never sent later when the
  connection returns.
- Scheduled alarms follow the same rule: one that could only start more than
  3 minutes after its time is skipped.
- Scheduled power and set point changes are the exception: they wait for the
  hardware for as long as it takes, and when several changes for the same
  setting are waiting, only the newest is sent.

#### Request body

```json
{
  "left": {
    "targetTemperatureF": 88,
    "isOn": true
  },
  "right": {
    "targetTemperatureF": 90,
    "isOn": false
  }
}
```

| Field | Accepts |
| --- | --- |
| `targetTemperatureF` | 55 to 110 |
| `secondsRemaining` | Whole number of seconds, 0 to 43200 |
| `isOn` | `true` turns a side on for 12 hours (the firmware's maximum); `false` turns it off |
| `isAlarmVibrating` | `false` stops a ringing alarm |
| `isPriming` | `true` starts a prime. `false` is accepted and ignored: no verified command stops an active prime. |
| `settings.ledBrightness` | Whole number, 0 to 100 |
| `settings.v`, `settings.gainLeft`, `settings.gainRight` | Whole numbers, 0 to 2147483647 |

- Out-of-range values and unknown keys return `400` and nothing is sent to
  the Pod.
- Read-only fields from the GET response (such as `currentTemperatureF` or
  `waterLevel`) are accepted and ignored.

Side effects:

- **Away mode:** while either side is in away mode, a change to one side is
  applied to both.
- **Stopping an alarm:** the server sends a one-second replacement alarm only
  to the tracked ringing side, then clears its ringing record and pending
  snooze. Dismissing an idle side sends no alarm command.
- **Manual temperature changes** pause that side's temperature schedule for 12
  hours when its next scheduled change is within 3 hours
  (`scheduleOverrides.temperatureSchedules` in `/api/settings`). On a Smart
  Schedule night a change holds the curve instead (see
  [`/api/rhythms/live`](#get-apirhythmslive)).
- **Suggestions from your changes:** while this is on, a `targetTemperatureF`
  written during a Rhythms sleep is noted as a hand change with source `api`,
  whichever app sent it, together with the bed's previous target and the value
  the rhythm planned. Taps, the cover buttons and the logo are noted the same
  way with source `tap`. Not noted:
  - a request that also sends `isOn: true` at the planned temperature
  - a change while the side is off
  - anything while the feature is off, the schedule is paused or the weekly
    schedule is running

## `/api/settings`

### GET

Returns the current settings. After the response: [general](#general-fields) ·
[one-time alarm and overrides](#one-time-alarm-and-overrides) ·
[pausing a side](#pausing-a-side) ·
[tap gestures](#tap-gestures) ·
[cover buttons](#cover-button-actions) ·
[feature flags](#feature-flags)

#### Response

```json
{
  "id": "d07caf20-4f6a-4a9b-be8e-012989b0a65f",
  "timeZone": "America/Los_Angeles",
  "temperatureFormat": "fahrenheit",
  "rebootDaily": true,
  "rawArchiveRetentionDays": 14,
  "updateChannel": "stable",
  "left": {
    "name": "Left",
    "awayMode": false,
    "adjustAutomatically": false,
    "alarmsEnabled": true,
    "scheduleOverrides": {
      "temperatureSchedules": { "disabled": false, "expiresAt": "" },
      "alarm": { "disabled": false, "timeOverride": "", "expiresAt": "" },
      "pause": { "active": false, "expiresAt": "" }
    },
    "oneOffAlarm": {
      "enabled": false,
      "fireAt": "",
      "vibrationIntensity": 100,
      "vibrationPattern": "rise",
      "duration": 30
    },
    "taps": {
      "doubleTap": { "type": "temperature", "change": "decrement", "amount": 2 },
      "tripleTap": { "type": "temperature", "change": "increment", "amount": 2 },
      "quadTap": { "type": "base_control", "behavior": "toggle_preset" },
      "logoDouble": { "temperatureF": 55, "minutes": 0 }
    },
    "buttons": { "invertButtons": false, "stepF": 1, "favoriteTemperatureF": 80 }
  },
  "right": { "...": "same shape as left" },
  "primePodDaily": {
    "enabled": true,
    "time": "14:00"
  },
  "features": {
    "sleepScore": true,
    "levelTemps": true,
    "oneOffAlarms": true,
    "presenceAutoOff": true,
    "nightstandTheme": true,
    "rhythms": true,
    "biometricsV2": false,
    "uncheckedCapPresence": false,
    "firmwareTargetReadout": false,
    "firmwareHealth": true,
    "tapDiagnostics": false,
    "coolingWarning": false,
    "metricsRetention": false,
    "metricsLowDiskProtection": true,
    "rhythmSuggestions": true,
    "otherSlotAccess": false,
    "coverButtons": false,
    "coverAutoRestore": false,
    "logoClickBuzz": false,
    "journalInMemory": false,
    "longFlashCommit": false,
    "rawInMemory": false,
    "targetTemperatureLabels": false,
    "alarmsWhenOff": false
  }
}
```

#### General fields

- `temperatureFormat` is `fahrenheit`, `celsius`, or `level` (the -10 to +10
  scale the Eight Sleep app uses). It changes only how temperatures are
  shown; all three map to the same Fahrenheit value.
- `updateChannel` is `stable` or `beta` and sets which releases the in-app
  updater offers. Stable offers stable releases only; beta offers both.
- `rawArchiveRetentionDays` (1 to 60, default 14) is how long the Pod keeps
  raw sensor recordings. Changing it rewrites `raw-archive.conf` in the data
  folder, which `scripts/archive-raw.sh` reads.

#### One-time alarm and overrides

- `oneOffAlarm` is a single alarm that rings once at `fireAt` (an ISO 8601
  date and time with offset) and then turns itself off, apart from the
  weekly alarms in `/api/schedules`. Its `duration` is at most 180 seconds
  (weekly alarms allow 300) and `vibrationIntensity` is 1 to 100.
- `scheduleOverrides.temperatureSchedules` pauses a side's scheduled
  temperature changes until `expiresAt`.
- `scheduleOverrides.alarm` turns a side's weekly alarms off until
  `expiresAt` (`disabled`), or sets one alarm at `timeOverride` (`HH:mm`)
  when that time comes before `expiresAt`.

#### Pausing a side

`scheduleOverrides.pause` pauses one side's schedule. `expiresAt` is an ISO
8601 date and time with offset, at most 14 days ahead, or `""` to pause until
the side is resumed.

While `active`:

- That side's scheduled power, temperature and weekly alarm jobs are skipped
  when they come due, and presence auto-off leaves the side alone. Skipped
  alarms do not ring late.
- The one-time alarm is not affected, so it rings if the side is on, or with
  `features.alarmsWhenOff` even if it is off.

When `expiresAt` passes, the server clears the pause after one minute. Ending
a pause, including Resume schedule in the app, turns an off side on if its
scheduled night is in progress:

- It runs the engine's scheduled power-on job at that moment, with its
  power-on temperature, manual hold rules and scheduled off time. When I get
  up can extend the night under its usual rules.
- The save answers as soon as the pause is stored; the side comes on a moment
  later.
- An away side or a side already on is left alone.
- When a scheduled start is due within two minutes, resume waits for it and
  checks once more three minutes later, but a server restart in that window
  drops the check.

#### Tap gestures

`taps` maps each gesture (`doubleTap`, `tripleTap`, `quadTap`) to an action.
Settings > Bed and sides > Tap gestures edits them, or Cover buttons on a Pod
5 hub with a Pod 5 cover.

| Action | What it does |
| --- | --- |
| `{ "type": "temperature", "change": "increment" \| "decrement", "amount": 0 to 10 }` | Changes the side's target |
| `{ "type": "set_temperature", "temperatureF": 55 to 110 }` | Sets that side to a whole Fahrenheit degree and turns the side on. Releases before 3.7.0 skip a gesture set to this and do nothing. |
| `{ "type": "base_control", "behavior": "toggle_preset" }` | Moves an adjustable base between its `relax` and `flat` presets |
| `{ "type": "alarm", "behavior": "snooze" \| "dismiss", "snoozeDuration": 60 to 600, "inactiveAlarmBehavior": "power" \| "none" }` | The shape upstream free-sleep uses; see below |

Tapping while an alarm rings:

- On the tested Pod 5 the firmware handles a double or triple tap while an
  alarm rings and stops it without changing the tap counters, so the
  configured action cannot snooze it.
- Nightstand notices the stop when the firmware's `dismissAlarm` value for
  that alarm rises above the highest it has seen, then clears the ringing
  record and any pending snooze without sending a command.
- On my Pod 5, a double tap stopped a Nightstand alarm this way and the
  dismissal was logged. The value's units are not verified. The exact rules
  are in the [protocol notes](../docs/EIGHT_SLEEP_PROTOCOL.md).

`taps.logoDouble` is not a gesture. It is for a Pod 5 hub, which logs how many
times the middle (logo) button was pressed:

- A double press with `minutes` 1 to 10 sets that side to `temperatureF` (55
  to 110) for that long, then returns it to the target from before the press.
- `minutes: 0`, the default, leaves a double press to `quadTap`.
- It acts only while the side is on and never turns it on. Any other change to
  the target during it ends it, and a second double press restarts it.
- A partial update merges, so `{ "minutes": 5 }` keeps the stored
  `temperatureF`.

#### Cover button actions

`buttons` is what the buttons on a Pod 5 cover do while
`features.coverButtons` is on, and only for clicks the firmware logged as
ignored. Settings > Bed and sides > Cover buttons edits them on a Pod 4 hub
with a Pod 5 cover.

- A plus click adds `stepF` (0 to 10, default 1) to that side's target and a
  minus click takes it away, within 55 to 110 F. `invertButtons: true` swaps
  plus and minus.
- A logo click stops a ringing or snoozed alarm on that side, as an alarm tap
  set to dismiss does. Otherwise it sets the side to `favoriteTemperatureF`
  (55 to 110, default 80) and turns it on.
- Firmware that reports the logo as a tap logs no ignored click for it, so
  `taps` stays in charge there.

#### Feature flags

Each key is under `features`.

| Flag | Default | What it does |
| --- | --- | --- |
| `sleepScore` | on | The sleep score and sleep stage routes; the app no longer shows either |
| `rhythms` | on | The Rhythms switch. It changes only through [`POST /api/rhythms/enable`](#post-apirhythmsenable) and [`POST /api/rhythms/disable`](#post-apirhythmsdisable) |
| `rhythmSuggestions` | on | Suggestions from your changes; each side's `adjustAutomatically` (off) lets it add a small suggestion by itself |
| `oneOffAlarms` | on | One-time alarms, apart from the weekly ones. While off, a set one-time alarm does not ring. |
| `presenceAutoOff` | on | Turns a side off after 45 minutes with no one on it, outside its scheduled on-window. Needs Biometrics. |
| `alarmsWhenOff` | off | Ring alarms when the side is off ([details](#ring-alarms-when-the-side-is-off)) |
| `biometricsV2` | off | New sleep tracking |
| `uncheckedCapPresence` | off | Capacitance presence on a Pod not yet checked ([details](#capacitance-presence-on-other-pods)) |
| `coverButtons` | off | Cover buttons ([details](#cover-buttons)) |
| `logoClickBuzz` | off | The Cover buttons buzz switch ([details](#cover-buttons)) |
| `coverAutoRestore` | off | Restart the cover service on its own: a Pod 5 hub runs the [`coverHealth` job](#apijobs) by itself once per silent side, under the same limits |
| `firmwareTargetReadout` | off | Shows the target and the measured water temperature the firmware reports |
| `firmwareHealth` | on | Shows firmware health messages and sensor-loss counters on System status |
| `tapDiagnostics` | off | Records button and tap candidates on System status |
| `coolingWarning` | off | Warns when the water keeps warming while the side should be cooling |
| `targetTemperatureLabels` | off | Show the Pod's target temperatures, for a Pod 5. It only changes how the app labels temperatures. |
| `metricsRetention` | off | With the next flag, decides what old detail is deleted, as [Metrics retention](../docs/METRICS_RETENTION.md) describes |
| `metricsLowDiskProtection` | on | See `metricsRetention` |
| `journalInMemory` | off | Keep the system log in memory ([details](#flash-and-log-switches)) |
| `longFlashCommit` | off | Write flash less often ([details](#flash-and-log-switches)) |
| `rawInMemory` | off | Keep raw sensor data in memory ([details](#keep-raw-sensor-data-in-memory)) |
| `otherSlotAccess` | off | SSH access to the other boot slot. Saving a change runs `scripts/boot_slot.sh`, and the setting is saved only if the script succeeds. |
| `nightstandTheme`, `levelTemps` | on | No longer read; they stay so stored settings keep validating |

- The default for `rhythms` is for a new install; see
  [`/api/rhythms`](#apirhythms).
- `firmwareTargetReadout`, `firmwareHealth`, `tapDiagnostics` and
  `coolingWarning` use what
  [`/api/services/firmware`](#apiservicesfirmware) collects.

##### Ring alarms when the side is off

With `alarmsWhenOff` on, weekly, one-time, replacement and Rhythms alarms ring
on a side that is off and are not reported as missed. Away mode still keeps
alarms quiet, and a pause or a day whose power schedule is off still skips
weekly alarms.

##### Capacitance presence on other Pods

`uncheckedCapPresence` matters only with `biometricsV2` on, on a Pod or
capacitance format not yet checked (any Pod but a Pod 5).

- Off: capacitance there only decides when vitals are taken, and the presence
  the server hears comes from the vibration sensor.
- On: the server hears capacitance presence, as it does on a Pod 5, once both
  sides have a learned level. The vibration sensor takes it back whenever
  capacitance places nobody in a bed in use for 10 of 15 minutes.

##### Cover buttons

`coverButtons` is for a Pod 4 hub with a Pod 5 cover, whose firmware ignores
short clicks on the cover's plus, minus and logo buttons.

- With it on, Nightstand reads those ignored clicks from `/persistent/*.RAW`
  and acts on them as [`buttons`](#cover-button-actions) says. A click can
  take 15 to 25 s to apply, because the firmware writes its log in batches.
- While off, the server opens no RAW files for buttons.
- A Pod 5 hub handles its buttons itself, so the switch does nothing there. On
  a Pod 5 hub the app's Cover buttons options change `taps` instead:
  `tripleTap` for plus, `doubleTap` for minus and `quadTap` for the logo. The
  plus and minus mapping comes from the Pod's logs; the logo is not yet
  checked on a Pod.

`logoClickBuzz` is one 3 s vibration at full power on a side after a middle
button press set its temperature or started a boost. It is skipped while an
alarm is ringing, snoozed, starting or due within seconds. An alarm due on
that side during the buzz is sent once it has ended.

##### Flash and log switches

`journalInMemory`:

- Saving it runs `scripts/journal_storage.sh` through sudo, which writes or
  removes a journald drop-in. The change applies at the next restart of the
  Pod.
- While the log is in memory and old journal files are left on flash, the
  server runs `journal_storage.sh tidy` at startup and then hourly to remove
  them.

`longFlashCommit`:

- Saving it runs `scripts/flash_commit.sh` through sudo, which remounts
  `/persistent` with `commit=60` (on) or `commit=5` (off) at once.
- Nothing is saved on the Pod; the server applies it again when it starts.
- A power cut can lose up to the last minute of sensor recordings and logs.

##### Keep raw sensor data in memory

Saving `rawInMemory` runs `scripts/raw_in_memory.sh` (`enable` or `disable`)
through sudo, which starts the firmware in a memory folder or puts it back and
restarts it. It has been tested on Pod 5 only.

A health check runs every 60 s while it is on and turns it off, saving the
reason, if the firmware misbehaves. A new file appearing in the memory folder
turns it off right away, even with a side on.

Responses when you change it:

- `400` if it comes with any other setting.
- `409` while a side is on or an alarm is due within 15 minutes, or while the
  side state cannot be read.
- `409` when turning it on, if the firmware streams over NATS or the Pod does
  not support it: the firmware start script or its systemd unit does not have
  the expected shape, no sensor summary was saved in the last 30 minutes,
  fewer than two RAW files were written in the last 40 minutes, the RAW files
  are too large, or there is not enough free memory.
- The script error status if the script refuses (RAW files too large, not
  enough free memory).
- `200` with a `warning` string when a turn-off went through but left RAW
  files in memory.
- `500` with an `error` saying the firmware did not start again when a
  turn-off left the firmware stopped. The switch is saved off.

The start script is checked through sudo once per server process when it
passes, and again after an hour when it does not; the rest is read on each
request. [`GET /api/rawInMemory`](#apirawinmemory) says whether the switch can
be offered.

### POST

Changes settings; send only the fields you want to change. The update is
merged into the stored settings, except that a gesture in `taps` is replaced:
send that gesture's whole action, with every field its `type` needs. Returns
the full updated settings.

Errors:

- `400`: the body does not match the schema, a pause would end in the past or
  more than 14 days ahead, or a pause is turned on while that side is in away
  mode.
- `409`: it would change `features.rhythms` (use `/api/rhythms/enable` or
  `/api/rhythms/disable`; sending the value it already has is fine).
- `rawInMemory` has [its own answers](#keep-raw-sensor-data-in-memory).

#### Request body

```json
{
  "timeZone": "America/Los_Angeles",
  "left": {
    "name": "Left",
    "taps": {
      "quadTap": { "type": "temperature", "change": "decrement", "amount": 1 }
    }
  },
  "primePodDaily": {
    "enabled": true,
    "time": "14:00"
  }
}
```

## `/api/settings/swap-count`

### GET

Returns `{ "count": N }`, the number of side swaps so far. The app keeps its
selected side per browser and flips it when this number has moved by an odd
amount since it last looked, so each phone stays on the same person.

## `/api/settings/swap-sides`

### POST

Moves each side's settings, schedules, rhythms and suggestion notes to the
other side, and records the time of the swap. Takes no body. Returns the saved
settings.

- Calibration and stored sleep data stay on the side that recorded them. After
  a swap, the `side` parameter of the `/api/metrics` routes means the person
  now on that side: their earlier rows come from the other side, each with its
  real `side`.
- It sends nothing to the hardware itself. Afterwards each side resumes its
  schedule, so a side whose scheduled night is running turns back on with its
  new settings.

Answers `409` with an `error` while:

- a side is on, or the bed's state cannot be read
- an alarm is due within 15 minutes
- a schedule is paused
- the sides were swapped less than a minute ago
- another operation is running
- the Rhythms data cannot be read

## `/api/schedules`

### GET

Returns the weekly schedule for both sides.

#### Response

```json
{
  "left": {
    "monday": {
      "temperatures": {
        "07:00": 72,
        "22:00": 68
      },
      "power": {
        "on": "20:00",
        "off": "08:00",
        "onTemperature": 82,
        "enabled": true
      },
      "alarm": {
        "time": "06:30",
        "vibrationIntensity": 100,
        "vibrationPattern": "rise",
        "duration": 10,
        "enabled": true,
        "alarmTemperature": 78
      },
      "alarms": [
        {
          "time": "06:30",
          "vibrationIntensity": 100,
          "vibrationPattern": "rise",
          "duration": 10,
          "enabled": true,
          "alarmTemperature": 78
        },
        {
          "time": "07:15",
          "vibrationIntensity": 100,
          "vibrationPattern": "rise",
          "duration": 10,
          "enabled": true,
          "alarmTemperature": 78
        }
      ]
    }
  }
}
```

### POST

Changes the weekly schedule; send only the sides and days you want to change.
Within a day, `power` is merged into what is stored, while `temperatures` and
`alarms` replace the stored values. Returns the full updated schedule.

Limits:

- Up to 10 alarms and 48 temperature changes per side and day. A day already
  stored above a limit can be saved at its current size but not grown.
- Alarm `duration` is 1 to 300 seconds and `vibrationIntensity` 1 to 100.
- Temperatures are whole °F from 55 to 110.

How the off time works:

- Each scheduled power-on also tells the firmware to turn the side off 5
  minutes after the scheduled off time (8 minutes when an alarm is due just
  before it), so the side turns off even if the server has stopped.
- A scheduled power off waits for an alarm of the same side that is due at
  that minute to finish ringing, for at most nine minutes, so the alarm does
  not find the side already off. It does not wait for an alarm that starts the
  next night.
- The power off is skipped if a scheduled power on for the same side is due at
  that minute or later.

#### Request body

```json
{
  "left": {
    "monday": {
      "power": {
        "on": "19:00",
        "off": "07:00",
        "enabled": true
      }
    }
  }
}
```

`alarms` or `alarm`:

- Use `alarms` to store several alarms for the same side and day. Nightstand
  schedules every enabled item and copies the first into `alarm` for older
  clients. Use `alarms: []` to clear every alarm.
- `alarm` is kept as the older single-alarm field. When only `alarm` is sent,
  it replaces the first item in `alarms` and keeps all later items, even if
  the first is disabled. On an empty day it creates that first item.

## `/api/rhythms`

Rhythms are named sleep plans per side, a weekly plan that picks a rhythm for
each weekday, and date changes that pick a different rhythm (or no sleep) for
one date. While Rhythms are active, the Pod follows them instead of the weekly
schedule.

- They are stored in `rhythmsDB.json`, apart from the weekly schedule. None of
  these routes changes `schedulesDB.json`.
- They are off unless `features.rhythms` is on. A new install starts with
  Rhythms on and creates the file at first start; an upgraded Pod keeps it off
  until `POST /api/rhythms/enable`.

### GET `/api/rhythms`

Returns whether Rhythms are on and the stored data.

- `data` is the stored file whenever it can be read, even when Rhythms are not
  active, and `null` otherwise.
- `revisions` holds a short hash of each side as returned here, present
  whenever `data` is not null. Send it back with `POST /api/rhythms` so a save
  made from an older copy is refused.
- `status.reason` is present when `active` is false. Later versions may add
  reasons:

| `status.reason` | Meaning |
| --- | --- |
| `flag-off` | Rhythms are turned off |
| `absent` | Not set up yet |
| `invalid` | The file could not be read |
| `unsupported-version` | Saved by a newer version |
| `fingerprint-mismatch` | The weekly schedule changed since Rhythms were set up |

#### Response

```json
{
  "status": { "enabled": true, "active": true },
  "data": {
    "version": 1,
    "legacyFingerprint": "7751bac1543dfb451bc211034ed29808b5d8c870fffe4c5883df45b158265704",
    "left": {
      "rhythms": {
        "workdays": {
          "id": "workdays",
          "name": "Workdays",
          "night": {
            "temperatures": { "23:00": 78, "03:00": 74 },
            "power": { "on": "22:00", "off": "07:00", "onTemperature": 82, "enabled": true },
            "alarm": { "time": "06:30", "vibrationIntensity": 80, "vibrationPattern": "rise", "duration": 30, "enabled": true, "alarmTemperature": 82 },
            "alarms": [
              { "time": "06:30", "vibrationIntensity": 80, "vibrationPattern": "rise", "duration": 30, "enabled": true, "alarmTemperature": 82 }
            ]
          },
          "wake": "06:30",
          "temperatureMode": "manual",
          "smart": { "baseLevel": 0, "intensity": "standard", "warmStart": true, "warmUp": true, "upEarly": false }
        }
      },
      "week": {
        "sunday": "workdays", "monday": "workdays", "tuesday": "workdays", "wednesday": "workdays",
        "thursday": "workdays", "friday": null, "saturday": null
      },
      "changes": [{ "date": "2026-10-12", "rhythmId": null }]
    },
    "right": { "rhythms": {}, "week": { "sunday": null, "monday": null, "tuesday": null, "wednesday": null, "thursday": null, "friday": null, "saturday": null }, "changes": [] }
  },
  "revisions": { "left": "3f9a0c21b7d4", "right": "a1c07e5590b2" }
}
```

`offWhenUp`, when `true`, turns the side off when the person gets up ("When I
get up"): after 10 minutes out of bed, and no later than 3 hours past the set
off time. It works for manual and Smart Schedule rhythms and is stored only
when on.

- Clients set both keys: the server does not copy it into `smart.offWhenUp`,
  and releases that read only that key need it to turn a Smart Schedule rhythm
  off when up.
- Versions 3.5.0 and 3.7 drop the rhythm key when they read the file; 3.5.0
  turns the side off at the set time, and 3.7 does the same for a manual
  rhythm.

### POST `/api/rhythms`

Saves one or both sides. A side that is sent replaces the stored side; a side
that is left out is kept. Returns the same body as `GET /api/rhythms`.

- **Keys:** the body accepts only `left`, `right` and `revisions`, and unknown
  keys anywhere inside a side are refused.
- **`revisions`** is optional. For each side sent with a revision, the save is
  refused unless the revision matches the stored side, for example when Adjust
  automatically added a suggestion after the page loaded. A side sent without
  one is saved as before.
- **Rhythms:** up to 12 per side, each stored under its own `id`. Each can
  have up to 48 temperature changes, or as many as it already has when more
  are stored.
- **Weekly plan and date changes** name existing rhythms or `null`.
- **Date changes:** up to 120 per side can be sent. Changes more than 7 days
  old are dropped before the side is checked. A date appears at most once, is
  a real date and is at most 60 days ahead in the Pod's time zone.
- **Overlaps:** two sleeps on the same side may not overlap, from now to 69
  days ahead. Date changes reach 60 days ahead, so the last days of that span
  hold the weekly plan alone and a clash between two weekly nights cannot hide
  behind changes. A sleep that has already ended is not checked, so an overlap
  never involves a sleep that is over.

#### Request body

```json
{
  "left": {
    "rhythms": { "workdays": { "...": "a full rhythm, as in the GET response" } },
    "week": { "sunday": "workdays", "monday": "workdays", "tuesday": "workdays", "wednesday": "workdays", "thursday": "workdays", "friday": null, "saturday": null },
    "changes": [
      { "date": "2026-10-12", "rhythmId": null },
      { "date": "2026-10-16", "rhythmId": "workdays" }
    ]
  },
  "revisions": { "left": "3f9a0c21b7d4" }
}
```

#### Errors

- `400 { "error": "Invalid request data", "details": [...] }`: the body does
  not match the schema.
- `400 { "error": "Invalid rhythms", "details": ["left: The Monday plan uses a rhythm that does not exist (nap)"] }`:
  a rule above is broken. Each detail starts with the side.
- `400 { "error": "Two sleeps would overlap", "overlaps": [{ "side": "left", "first": "2026-10-12", "second": "2026-10-13" }] }`:
  `first` and `second` are the start dates of the two sleeps.
- `409 { "error": "This schedule changed on the Pod. Go back to see the change, then edit again." }`: a sent revision no
  longer matches the stored side. Nothing is saved; load the rhythms again.
- `409 { "error": "...", "state": "absent" }`: nothing is saved unless the
  stored file can be read. The text depends on `state`: `absent` is
  "Rhythms are not set up on this Pod", `unsupported` is "The saved rhythms
  are from a newer version" and `invalid` is "The saved rhythms could not be
  read". Switch on `state`, not the text.

### GET `/api/rhythms/sleeps`

Returns the sleeps of one side that overlap a window: from Rhythms when they
are active, otherwise from the weekly schedule as stored.

- Query: `side` (`left` or `right`), `from` and `to` (ISO 8601 date times with
  an offset, `to` after `from`, at most 16 days apart). Any other query key is
  refused with `400`.
- A sleep is named by the date it starts, in the Pod's time zone. `rhythmId`
  is `null` for sleeps from the weekly schedule. Events are sorted by time.
- Alarms are left out when the side's alarms are turned off.
- Away mode, while Rhythms are active: an away side gets the present side's
  sleeps, with `side` naming the present side and no alarms, because alarms
  ring only on the present side. If both sides are away the answer is `[]`.
- For a Smart Schedule sleep, `start` is when the bed turns on (20 or 30
  minutes before bedtime) and `smartCurve` gives `bedtime`, `coolStart`,
  `wake`, `daySleep` and the curve `points` (ISO times). The temperature
  events follow the curve.

#### Response

```json
[
  {
    "side": "left",
    "date": "2026-10-05",
    "rhythmId": "workdays",
    "start": "2026-10-06T05:00:00.000Z",
    "end": "2026-10-06T14:00:00.000Z",
    "wake": "2026-10-06T13:30:00.000Z",
    "night": { "...": "the rhythm's night" },
    "mode": "manual",
    "events": [
      { "kind": "power-on", "at": "2026-10-06T05:00:00.000Z", "temperatureF": 82 },
      { "kind": "temperature", "at": "2026-10-06T06:00:00.000Z", "temperatureF": 78 },
      { "kind": "temperature", "at": "2026-10-06T10:00:00.000Z", "temperatureF": 74 },
      { "kind": "alarm", "at": "2026-10-06T13:30:00.000Z", "alarm": { "...": "the alarm" }, "index": 0 },
      { "kind": "power-off", "at": "2026-10-06T14:00:00.000Z" }
    ]
  }
]
```

### GET `/api/rhythms/live`

Returns the Smart Schedule night that is running for a side, read from memory.
It writes nothing.

- Query: `side` (`left` or `right`). A missing or unknown side, or any other
  query key, is refused with `400`.
- The answer is `null` when Rhythms are not active, when the side has no Smart
  Schedule sleep being followed, or when both sides are in away mode.
- A side in away mode gets the present side's night, with `side` naming the
  present side.
- A manual temperature change on a Smart Schedule night holds the current
  level until the curve's next phase starts, at most 3 hours. A change made
  before the cool-down holds until the cool-down starts. `hold.until` is that
  end. Holds are kept in memory only, so a server restart drops them.

#### Response

```json
{
  "side": "left",
  "date": "2026-10-05",
  "phase": "cooldown",
  "waiting": false,
  "coolStart": "2026-10-06T05:20:00.000Z",
  "hold": { "until": "2026-10-06T06:10:00.000Z" },
  "baseSince": null,
  "nextChange": { "at": "2026-10-06T06:10:00.000Z", "level": -4, "phase": "hold" }
}
```

- `date` is the date the sleep starts, in the Pod's time zone.
- `phase` is the curve phase now: `prewarm`, `bedtime`, `cooldown`, `hold`,
  `warmup`, `wake` or `after`. It is `null` when none applies. Later
  versions may add phases.
- `waiting` is `true` while the cool-down waits for the person to get into
  bed.
- `coolStart` is when the cool-down starts or started, rounded up to the
  minute, like the curve:
  - Before the night's start is decided, and when presence is stale or
    unknown, it is the bedtime.
  - While `waiting` is `true` it is the latest the cool-down can start, 2
    hours after the bedtime.
  - Once the start is decided it is that start.
- `hold` is `null` when no manual change is holding the curve. A hold never
  runs past the power off.
- `baseSince` is when the curve was released to the base level, or `null`
  while it has not been. That happens when the person gets up early, if that
  setting is on, or leaves the bed between the wake time and 30 minutes
  after it.
- `nextChange` is the next change of the curve and the phase it starts, or
  `null` when none is left.
  - `level` is a level on the same -10 to +10 scale as `baseLevel`, not a
    temperature.
  - Points that a hold or a release to the base level suppresses are skipped,
    so `nextChange.at` is never before `hold.until`.
- `offWhenUp` is present only on a "When I get up" sleep while presence is
  fresh: `{ "by": "<instant>" }`, the latest the side turns off.
- Instants are ISO 8601 strings with an offset.

### Suggestions from your changes

Needs `features.rhythmSuggestions`. The Pod notes temperature changes made by
hand during a Rhythms sleep, and what the schedule set, in
`rhythms-changes.jsonl`, next to the other Rhythms history. These routes never
write `rhythmsDB.json` or `settingsDB.json`. Adding a suggestion is an
ordinary `POST /api/rhythms`.

#### GET `/api/rhythms/suggestions`

Query: `side` (`left` or `right`). A missing or unknown side is refused with
`400 { "error": "..." }`.

Returns `{ "enabled", "nights", "suggestions", "dismissed", "log", "applied" }`.
While the feature or Rhythms is off, `enabled` is `false`, `nights` is `{}`,
`suggestions`, `dismissed` and `log` are `[]`, and `applied` is left out.

**`nights`** has one entry per rhythm on the side, keyed by rhythm id:

- `counted`: nights noted under the current plan
- `needed`: the usual number of counted nights before a suggestion
- `changed`: nights with a change that counts
- `earlier`: notes exist from before the plan last changed
- `reason`: `few-nights`, `no-change`, `inconsistent`, `too-small`, `refused`,
  `dismissed` or `suggested`

**`suggestions`** has at most one entry per rhythm: `rhythmId`, `near` and
`rows`.

- A row is one of:
  - a `step`: `time`, `temperatureF`, `plannedF`, and optionally `replaces`
    and `thenBack`
  - an `on`: the power-on temperature
  - a `base`: `baseLevel` and `currentBaseLevel` on the -10 to +10 scale
- Every row also has `key`, `direction`, `supporting`, `firstNight`,
  `lastNight` and `supportingDates`.
- A `near` entry is one row that is below the usual gate and is offered only
  when it is close.
- While the side's Adjust automatically switch is off, an entry may also have
  `wouldAddOn`: the local date it would have been added on, if a preview
  stands on the rhythm's current plan. It is informational and not shown in
  the app.

**`dismissed`** lists hidden rows: `id`, `rhythmId`, `key`, `time`, `scope`
(`later` or `plan`) and `nightsLeft`. A `later` entry has a `null` key and
time.

**`log`** lists the side's noted nights, newest first: the nights the counts
use and each rhythm's last 14 ended nights under any version of it. Each has:

- `date`, `rhythmId`, `tonight`, `excluded`, `start` and `endMin`
- `samePlan`: the night ran the rhythm as saved now
- `plan`: the plan's steps, empty when `samePlan` is false
- `changes`: the changes made (`at`, `fromF`, `targetF`, `plannedF`, `held`,
  `source`)
- `sets`, when the Pod wrote them: what the schedule set that night (`at`,
  `temperatureF`, `null` for the power-off)

**`applied`** lists the side's automatic adds, newest first:

- `id`, `rhythmId` and the `row` added
- `before`: the earlier base level or set point at the row's time, `null` when
  there was none
- `counted`: the nights behind it
- `appliedAt`, and `undoneAt` (`null` until undone)

```json
{
  "enabled": true,
  "nights": {
    "workday": { "counted": 6, "needed": 5, "changed": 6, "earlier": false, "reason": "suggested" }
  },
  "suggestions": [
    {
      "rhythmId": "workday",
      "near": false,
      "rows": [
        {
          "kind": "step", "key": "step:down", "direction": "down", "supporting": 6,
          "firstNight": "2026-10-09", "lastNight": "2026-10-14", "supportingDates": ["2026-10-09"],
          "time": "23:30", "temperatureF": 79, "plannedF": 82
        }
      ]
    }
  ],
  "dismissed": [],
  "log": [],
  "applied": []
}
```

#### POST `/api/rhythms/suggestions/dismiss`

Hides suggestions for a rhythm. One of two bodies:

- `{ "side", "rhythmId", "scope": "later" }` hides every suggestion for the
  rhythm for 14 nights.
- `{ "side", "rhythmId", "scope": "plan", "rows": [{ "key", "time" }] }` stops
  suggesting the listed rows while the rhythm's plan stays as it is. One to
  three rows.

Responses:

- `200 { "ids": ["..."] }`: one id per note written, to pass to restore.
- `400`: invalid body.
- `404`: the side has no such rhythm.
- `409`: the feature is off, or Rhythms is not active.

#### POST `/api/rhythms/suggestions/undo`

Undoes one automatic add. Only that add's row is reversed; everything else on
the rhythm stays as it is.

Body: `{ "side", "id" }`, an `id` from `applied`.

Responses:

- `204`: undone.
- `400`: invalid body.
- `404`: nothing was added with that id on that side, or the rhythm is gone.
- `409`: already undone, the rhythm changed since the add (edit it by hand),
  the feature is off, Rhythms is not active, or the saved rhythms cannot be
  read.

#### POST `/api/rhythms/suggestions/restore`

Brings back hidden suggestions.

Body: `{ "side", "ids": ["..."] }`, ids from `dismissed` or from the dismiss
response.

Responses:

- `204`: saved.
- `400`: invalid body.
- `404`: none of the ids is a hidden note on that side.
- `409`: the feature is off, or Rhythms is not active.

#### POST `/api/rhythms/suggestions/exclude`

Leaves a night out of the count, or counts it again.

Body: `{ "side", "rhythmId", "date", "excluded" }`.

Responses:

- `204`: saved.
- `400`: invalid body, or the rhythm has no notes for that date on that side.
- `404`: the side has no such rhythm.
- `409`: the feature is off, or Rhythms is not active.

#### POST `/api/rhythms/suggestions/forget`

Deletes all notes, for both sides. The body is ignored. Works while the
feature is off. Returns `204`. Rhythms keep their automatic adds; only the
records of them go.

### POST `/api/rhythms/enable`

Turns Rhythms on and rebuilds the Pod's jobs. The first time, it converts the
weekly schedule into rhythms. Later times it keeps the saved rhythms and
accepts the weekly schedule as it is now.

The body must be empty or `{}`; any key is refused with `400`.

Responses:

- `200 { "converted": true }`: `converted` is `true` when this call created
  the rhythms from the weekly schedule.
- `409 { "error": "..." }`: the saved rhythms are from a newer version or
  cannot be read, or a night in the weekly schedule cannot become a rhythm.
  Nothing changes.

### POST `/api/rhythms/disable`

Turns Rhythms off, hands a sleep in progress back to the weekly schedule and
rebuilds the Pod's jobs. The weekly schedule is restored as it was, with
nothing copied back from Rhythms.

Body: `{ "powerOffNow": true }` powers off a side that is running a Rhythms
sleep instead of leaving it on. The key is optional and defaults to `false`;
anything else is refused with `400`.

Returns `200` with one entry per side, even when a side's hardware write
failed:

```json
{
  "sides": [
    { "side": "left", "action": "kept-on-until", "until": "2026-10-06T14:00:00.000Z", "alarmOverrideSet": false },
    { "side": "right", "action": "legacy-takes-over", "until": "2026-10-06T14:30:00.000Z", "alarmOverrideSet": false, "deviceUpdateFailed": true }
  ]
}
```

| `action` | Meaning |
| --- | --- |
| `none` | Nothing was running |
| `legacy-takes-over` | The weekly schedule runs the rest of the night, until `until` |
| `kept-on-until` | The side stays on until `until`, and the firmware turns it off 5 minutes after that |
| `powered-off` | The side was powered off |

- With `kept-on-until`, the side's remaining alarms still ring, except on an
  away side, which has none. They are held in memory only, so a server
  restart, including the daily reboot, drops them.
- `alarmOverrideSet` is `true` when the side's weekly alarms are switched off
  until `until` because that night's alarm already rang.
- `deviceUpdateFailed` is present and `true` when the Pod could not be told to
  change that side; the settings change was still made.

## `/api/execute`

### POST

> [!CAUTION]
> This sends one Franken command to the Pod and bypasses the checks the other
> routes make. Read
> [docs/EIGHT_SLEEP_PROTOCOL.md](../docs/EIGHT_SLEEP_PROTOCOL.md) first.

| `command` | `arg` |
| --- | --- |
| `TEMP_LEVEL_LEFT`, `TEMP_LEVEL_RIGHT` | A plain whole number from -100 to 100 |
| `LEFT_TEMP_DURATION`, `RIGHT_TEMP_DURATION` | A plain whole number of seconds from 0 to 43200 |
| `ALARM_LEFT`, `ALARM_RIGHT` | A hex-encoded CBOR object, below |
| `HELLO`, `SET_TEMP`, `SET_ALARM`, `SET_SETTINGS`, `PRIME`, `DEVICE_STATUS`, `ALARM_CLEAR` | A string, or no `arg` |

- Any other `command` or a value of another type is refused with `400`. So is
  text such as `1e2`, `0x10`, `10.5` or a padded number for the four commands
  that take a whole number.
- A `400` answers `{ "message": "..." }`, and nothing is sent to the Pod.
- Command 17, known elsewhere as `STOP_PRIME` or `ALARM_SOLO`, is excluded
  because its meaning is disputed and unverified.

The alarm object has:

| Key | Value |
| --- | --- |
| `pl` | Integer from 0 to 100 |
| `du` | Integer from 1 to 2147483 seconds |
| `pi` | `double` or `rise` |
| `tt` | Nonnegative safe integer in Unix seconds |

Future target times return `400` before any hardware command. The in-memory
tracker supports immediate ringing alarms, not pending firmware starts.
Accepted raw alarms remain tracked for `du` seconds after command acceptance
so they can be dismissed.

#### Request body

```json
{
  "command": "TEMP_LEVEL_LEFT",
  "arg": "20"
}
```

#### Response

```json
{
  "success": true,
  "message": "Command 'TEMP_LEVEL_LEFT' executed successfully."
}
```

## `/api/alarm`

### POST

Starts the vibration alarm now, apart from any schedule. The app uses it to
try alarm patterns and strengths.

#### Request body

| Field | Accepts |
| --- | --- |
| `side` | `left` or `right` |
| `vibrationIntensity` | 1 to 100 |
| `vibrationPattern` | `double` or `rise` |
| `duration` | 1 to 300 seconds; the alarm rings for at least 10 |
| `force` | Optional; starts the alarm even for a side that is off or in away mode |

Any other key returns `400`. The Pod gets the `rise` pattern only when its hub
is detected as a Pod 5; any other or unknown hub gets `double`, which rings on
every Pod. The same rule applies to scheduled and one-time alarms.

```json
{
  "side": "left",
  "vibrationIntensity": 50,
  "vibrationPattern": "rise",
  "duration": 10,
  "force": false
}
```

#### Response

Returns the weekly schedule once the start command has been sent, not when the
alarm ends.

- `503` with `{ "error": { "message": "..." } }`: the alarm did not start, for
  example because the hardware connection was not back within 10 seconds.
- Without `force`, an alarm for a side that is off or in away mode does not
  start either.

## `/api/alarm/snooze`

### POST

Snoozes the alarm ringing on a side, the same as a snooze tap on the cover: the
alarm stops now and rings again with the same settings when the snooze ends.

#### Request body

`side` (`left` or `right`). Any other key returns `400`.

```json
{ "side": "left" }
```

#### Response

```json
{ "snoozedUntil": "2026-10-07T13:35:00.000Z" }
```

The snooze lasts as long as the side's first double, triple or quad tap set to
snooze, or 300 seconds if none is. It is held in memory, so a server restart
drops it. Stop alarm (`POST /api/deviceStatus` with
`{ "<side>": { "isAlarmVibrating": false } }`) also cancels a snoozed alarm.

Errors:

- `409` with `{ "error": "No alarm is ringing on this side" }`: nothing is
  ringing, including when the alarm is already snoozed; that snooze is kept.
- `503` with `{ "error": { "message": "..." } }`: the alarm did not stop; the
  snooze is still set.

## `/api/alarms/missed`

### GET

Lists alarms from the last 7 days that were due but did not ring, newest last,
at most 20. The app shows them so a missed alarm is not silent. Alarms on a
side in away mode, or paused, are not listed: they are not meant to ring.

#### Response

```json
{
  "missed": [
    {
      "id": "left-2026-10-06T13:30:00.000Z-not-running",
      "side": "left",
      "at": "2026-10-06T13:30:00.000Z",
      "reason": "not-running",
      "recordedAt": "2026-10-06T13:41:12.000Z"
    }
  ]
}
```

| `reason` | Meaning |
| --- | --- |
| `not-running` | The server was stopped when the alarm was due |
| `late` | The Pod could be reached only after the alarm's time had passed |
| `failed` | Sending the alarm to the Pod failed |
| `unconfirmed` | The Pod did not answer, or the server stopped while the alarm was being sent, so it may or may not have rung |
| `error` | The server failed before it asked the Pod to ring |
| `side-off` | The side was off and `features.alarmsWhenOff` is off, so the alarm does not ring |

### POST `/api/alarms/missed/dismiss`

Removes missed alarms from the list. Answers `204 No Content`.

Body: `{ "ids": ["..."] }`, up to 50 ids from the list above. Unknown ids are
ignored; any other key returns `400`.

## `/api/alarms/next`

### GET

Gives each side's next scheduled alarm: weekly, replacement, one-time or
Rhythms. A side with no alarm left is `null`, and so is one in away mode unless an
alarm is snoozed. While jobs are
being re-planned, the answer waits until they are planned.

#### Response

```json
{ "left": { "at": "2026-10-07T13:30:00.000Z" }, "right": null }
```

- It lists the alarm as scheduled. A side that is off at that time does not
  ring unless `features.alarmsWhenOff` is on.
- An alarm that a replacement alarm overrides is left out.
- While the side is paused, alarms that fall in the pause are left out, except
  the one-time alarm, which the pause does not affect. A weekly alarm that
  falls in a pause with an end time is given at its first run after the pause
  ends.
- A snoozed alarm is included at the time it rings again, even for a side in
  away mode.

## `/api/base-control`

Adjustable base control over Bluetooth. It has not been tested with a base.
The base's position is kept in memory as the base reports it.

### GET `/api/base-control`

Current base status. `isMoving` reads `false` once no position update has
arrived for 15 seconds.

#### Response

```json
{
  "head": 30,
  "feet": 0,
  "isMoving": false,
  "lastUpdate": "2026-04-26T10:12:34Z",
  "isConfigured": true
}
```

### POST `/api/base-control`

Moves the base to a position.

#### Request body

| Field | Range | Required | Default |
|---|---|---|---|
| `head`     | 0 to 60 (degrees) | yes | none |
| `feet`     | 0 to 45 (degrees) | yes | none |
| `feedRate` | 30 to 100         | no  | 50   |

```json
{ "head": 25, "feet": 10, "feedRate": 50 }
```

#### Response

```json
{ "success": true, "position": { "head": 25, "feet": 10, "feedRate": 50 } }
```

### POST `/api/base-control/preset`

Moves to a preset defined in `server/src/8sleep/basePresets.ts`: `flat`,
`sleep`, `relax` or `read`. Any other name returns `400`.

#### Request body

```json
{ "preset": "relax" }
```

#### Response

```json
{ "success": true, "preset": "relax", "position": { "head": 30, "feet": 15, "feedRate": 50 } }
```

### POST `/api/base-control/stop`

Stops any base movement.

#### Response

```json
{ "success": true, "message": "Stop command sent" }
```

## `/api/jobs`

### POST

Runs one or more jobs now. Returns `204 No Content` once they have started.

#### Request body

An array of job keys:

```json
["analyzeSleepLeft", "analyzeSleepRight"]
```

| Key | What it does |
| --- | --- |
| `analyzeSleepLeft`, `analyzeSleepRight` | Runs sleep detection over the last 24 hours |
| `biometricsCalibrationLeft`, `biometricsCalibrationRight` | Recalibrates the capacitance sensor's presence thresholds over the last 2 hours |
| `reboot` | Restarts the Pod now (`sudo /sbin/reboot`) |
| `coverHealth` | Restarts the firmware's `frank.service`, for a cover side that has gone silent |
| `update` | Starts `free-sleep-update.service`, the same as `/api/update` |

> [!WARNING]
> Run calibration only with an empty bed: this manual run skips the
> occupied-bed check. Scheduled calibration uses a separate 6-hour lookback.

`coverHealth` runs through
`sudo /bin/bash /usr/local/lib/nightstand/live/scripts/cover_restore.sh`. The
script keeps the same hourly limit and logs each attempt to
`/persistent/nightstand-logs/cover-restore.log`. It is refused with `409` and
the reason as `message` unless all of these hold:

- the hub is a Pod 5 with exactly one side silent
- no alarm is ringing, snoozed or due within 10 minutes
- the Pod is not priming
- no update, rollback or restart is under way
- the last restart was over an hour ago

Repeated keys in one request run once.

#### Errors

- `400`: `reboot` and `update` are in the same request.
- `409`: an analysis or calibration for the same side is already queued or
  running. Nothing starts.
- `409` with a `message`, for `update`: a side is on, an alarm is due within 15
  minutes, or the bed's state cannot be read. This key cannot confirm a bed in
  use (see [`/api/update`](#apiupdate)).
- `409` with a `message`, for `reboot`: an update, rollback or switch is
  starting or running.
- `409` with a `message`, after a reboot has been issued: update, rollback,
  switch and further reboots are refused until the Pod restarts (or for 5
  minutes if it does not).

## `/api/metrics/sleep`

Sleep records are periods in bed found by the nightly analysis.

### GET

Returns the sleep records that overlap a range, oldest first.

- Query, all optional: `side` (`left` or `right`), `startTime` and `endTime`
  (ISO 8601). A malformed value returns `400`.
- Without either date bound, the range is the last 90 days through now,
  including records overlapping its start. An explicit `startTime` or
  `endTime` keeps its supplied range without this limit.

#### Response

```json
[
  {
    "id": 1,
    "side": "left",
    "entered_bed_at": "2026-10-05T22:04:00-07:00",
    "left_bed_at": "2026-10-06T06:31:00-07:00",
    "sleep_period_seconds": 30420,
    "times_exited_bed": 1,
    "present_intervals": [
      ["2026-10-05T22:04:00-07:00", "2026-10-06T03:10:00-07:00"],
      ["2026-10-06T03:14:00-07:00", "2026-10-06T06:31:00-07:00"]
    ],
    "not_present_intervals": [
      ["2026-10-06T03:10:00-07:00", "2026-10-06T03:14:00-07:00"]
    ]
  }
]
```

Times are ISO 8601 in the Pod's time zone. `sleep_period_seconds` is time in
bed, and `times_exited_bed` counts trips out of bed.

### PUT `/api/metrics/sleep/:id`

Edits a sleep record, for example a bedtime that was off because of a
presence-detection glitch. Returns the updated record.

- Send only the fields to change: `side`, `entered_bed_at`, `left_bed_at`,
  `sleep_period_seconds`, `times_exited_bed`, `present_intervals` or
  `not_present_intervals`, with times as ISO 8601 strings with an offset. An
  `id` in the body is ignored.
- When either bed time changes, `sleep_period_seconds` and `times_exited_bed`
  are recalculated unless the body sets them.
- When a record moves, its retained nightly summary moves with it, in the same
  transaction.

Errors:

- `400`: `:id` is not a positive whole number, `left_bed_at` would be before
  `entered_bed_at`, or the body has negative counts, reversed intervals, or
  times before 1970 or after 2038.
- `404`: no record has that id.
- `409`: the new times overlap another record on the same side.

### DELETE `/api/metrics/sleep/:id`

Removes a sleep record, for naps or false detections that should not count.
The night's retained summary, if any, is removed with it. Returns
`204 No Content`.

Errors:

- `400`: the id is not a positive whole number.
- `404`: no record has it.

## `/api/metrics/vitals`

These are estimates from the bed's sensors. 0 means no estimate.
[What the numbers are](../biometrics/BIOMETRICS.md#what-the-numbers-are) says
how each estimate was checked.

- `hrv` is SDNN in milliseconds and fails often; the app does not show it.
- With old tracking, rows have `estimator` null (or leave it out), and the
  current `breathing_rate` estimate does not track breathing, so the app does
  not show it.
- With New sleep tracking on, rows written by the newer estimators have
  `estimator` 2, and their `breathing_rate` (whole breaths per minute) and
  `resp_rate` (one decimal) come from a newer estimate that the app shows.

### GET

Returns vitals rows, about one a minute while someone is in bed, oldest first.

- Query, all optional: `side`, `startTime` (ISO 8601, defaults to 24 hours
  before `endTime`) and `endTime` (ISO 8601, defaults to now).
- The range can be at most 7 days long. A longer range, or a malformed `side`,
  `startTime` or `endTime`, returns `400`.

#### Response with New sleep tracking off

```json
[
  {
    "id": 1,
    "side": "left",
    "timestamp": 1739656800,
    "heart_rate": 62,
    "hrv": 0,
    "breathing_rate": 14
  }
]
```

#### Response with New sleep tracking on

```json
[
  {
    "id": 2,
    "side": "left",
    "timestamp": 1739656860,
    "heart_rate": 61,
    "hrv": 48,
    "breathing_rate": 14,
    "hr_quality": 0.82,
    "rmssd": 41.3,
    "sdnn": 47.9,
    "hrv_coverage": 0.9,
    "resp_rate": 13.6,
    "resp_quality": 0.71,
    "estimator": 2
  }
]
```

`timestamp` is epoch seconds, not an ISO 8601 string. With New sleep
tracking on, the newer columns are `null` on rows from the older estimators
and wherever an estimate failed its quality check.

## `/api/metrics/vitals/summary`

### GET

Returns summary statistics for vitals over a range.

- Query, all optional: `side`, `startTime` and `endTime` (ISO 8601). When both
  time bounds are missing, it summarizes the last 90 days, ending now. A
  single bound leaves the other end unbounded. A malformed value returns
  `400`.
- `avgHRV` averages only `hrv` values from 30 to 120.
- `avgBreathingRate` averages `breathing_rate` values from 5 to 20 with New
  sleep tracking off. With it on, it averages `resp_rate`, so nights without
  the newer estimate give 0.

Retained nightly summaries:

- An exact recorded night uses its retained summary after detail pruning.
  Larger ranges combine fully enclosed, non-overlapping retained nights with
  remaining detail. Arbitrary slices within a pruned night cannot be rebuilt.
- Retained nights also return optional `retained.avgHeartRate` and
  `retained.avgBreathingRate`, the rounded positive-only averages displayed by
  the app. The breathing value uses `resp_rate`. The ordinary summary fields
  keep their existing filters and rounding.
- Retention never deletes nightly summaries, sleep records, scores or
  movement. See [Metrics retention](../docs/METRICS_RETENTION.md) for the two
  settings and the limits of reusable database space.

#### Response

```json
{
  "avgHeartRate": 62,
  "minHeartRate": 54,
  "maxHeartRate": 80,
  "avgHRV": 45,
  "avgBreathingRate": 14
}
```

## `/api/metrics/movement`

### GET

Movement totals per time bucket, derived from the vibration sensor by the
nightly analysis. The sleep stage rules use them.

- Query, all optional: `side`, `startTime` and `endTime` (ISO 8601). As with
  `/api/metrics/vitals`, `endTime` defaults to now and `startTime` to 24 hours
  before it, and a range longer than 7 days returns `400`.

#### Response

```json
[
  { "id": 1, "side": "left", "timestamp": 1739657100, "total_movement": 312 },
  { "id": 2, "side": "left", "timestamp": 1739657400, "total_movement": 87 }
]
```

## `/api/metrics/presence`

### GET

Presence on each side, kept in memory, so it resets when the server
restarts. Before the first observation, each side is `{ "present": false }`
with no timestamps; this means unobserved, not a confirmed empty bed.

#### Response after observations

```json
{
  "left": {
    "present": false,
    "stateChangedAt": "2025-12-18T00:05:00-08:00",
    "lastUpdatedAt": "2025-12-18T00:12:34-08:00",
    "lastPresenceAt": "2025-12-18T00:05:00-08:00"
  },
  "right": {
    "present": true,
    "stateChangedAt": "2025-12-17T22:00:00-08:00",
    "lastUpdatedAt": "2025-12-18T00:12:34-08:00",
    "lastPresenceAt": "2025-12-18T00:12:34-08:00"
  }
}
```

The server sets the timestamps, in the Pod's time zone:

- `stateChangedAt` records the first observation or the latest entry or
  exit. Repeated reports of the same state do not move it.
- `lastUpdatedAt` moves on every accepted report for that side, so clients
  can tell when the stream has stopped.
- `lastPresenceAt` moves on entry, while present and on exit. It is absent
  until presence has been observed. Presence auto-off uses it for the time
  since someone was in bed.

### POST

The biometrics service posts changes and a periodic heartbeat. Send at least
one side, each with a boolean `present`. Timestamps in the body are ignored.

#### Request body

```json
{ "left": { "present": true } }
```

#### Response

Returns the current state for both sides (`200`). A side left out keeps its
state and timestamps. A first observation, an entry or an exit is also sent on
the `presence` [WebSocket channel](#channels).

A body with no side, or a side without a boolean `present`, returns `400`.

## `/api/metrics/sleep-stages`

The app no longer shows sleep stages. The route stays for API clients.

### GET

Classifies each 5-minute bucket of a range as awake, REM, light or deep, from
fixed rules over heart rate, HRV, breathing and movement. There is no machine
learning, and the stages have not been compared with a sleep study. See
[biometrics/DEVELOPER.md](../biometrics/DEVELOPER.md).

- Query, all required: `side`, `startTime` and `endTime`. The range must be at
  most 48 hours, with `endTime` after `startTime` (`400` otherwise).

#### Response

```json
{
  "active": true,
  "epochs": [
    { "startUnix": 1739659200, "endUnix": 1739659500, "stage": "deep" },
    { "startUnix": 1739659500, "endUnix": 1739659800, "stage": "rem" }
  ],
  "totals":      { "awake": 0,    "rem": 5400, "light": 12000, "deep": 5100 },
  "percentages": { "awake": 0,    "rem": 24,   "light": 53,    "deep": 23 },
  "totalSeconds": 22500,
  "lowCoverage": false
}
```

- `totals` are seconds per stage.
- `lowCoverage` is `true` when fewer than 60% of the buckets have a heart
  rate reading, too few to find sleep onset and offset. The stage totals are
  then not a usable time asleep.
- `active` is `false`, with empty epochs and zero totals and no
  `lowCoverage`, when `features.sleepScore` or biometrics is off.

## `/api/metrics/sleep-score`

The app no longer shows the sleep score. The route stays for API clients.

### GET

Returns a score from 0 to 100 for one sleep period, from two parts. It uses
the sleep record that covers the range, or the range itself when there is
none.

- `duration`: time in bed, 100 at 8 hours and 10 points less for each hour away
  from it.
- `continuity`: trips out of bed, 100 with none and 15 points less for each.
- Query, all required: `side`, `startTime` and `endTime`. The range must be at
  most 48 hours, with `endTime` after `startTime` (`400` otherwise).

#### Response

```json
{
  "active": true,
  "score": 92,
  "components": {
    "duration": { "score": 98, "weight": 0.4, "value": "7h 45m in bed", "available": true },
    "continuity": { "score": 85, "weight": 0.3, "value": "1 trip out of bed", "available": true },
    "hrv": { "score": 0, "weight": 0.15, "value": "", "available": false },
    "restingHr": { "score": 0, "weight": 0.15, "value": "54 bpm", "available": false }
  }
}
```

- Only parts with `available: true` count, and their weights are scaled to
  add up to 1, so the score is duration and continuity weighted 4 to 3.
- `hrv` and `restingHr` are kept in the response for older clients. Both are
  always `available: false` and carry no weight. `restingHr.value` is the
  lowest heart-rate estimate in the range, for information only.
- `active` is `false`, with `score: null` and empty `components`, when
  `features.sleepScore` or biometrics is off.

## `/api/services`

### GET

Returns the Biometrics switch and the state of its background jobs.

#### Response

```json
{
  "biometrics": {
    "enabled": true,
    "jobs": {
      "installation": {
        "name": "Biometrics installation",
        "message": "",
        "status": "healthy",
        "description": "Whether or not biometrics was installed successfully",
        "timestamp": ""
      },
      "stream": {
        "name": "Biometrics stream",
        "message": "",
        "status": "healthy",
        "description": "Consumes the sensor data as a stream and calculates biometrics",
        "timestamp": "2025-11-01T17:14:50.003582+00:00"
      },
      "analyzeSleepLeft": {
        "name": "Analyze sleep - left",
        "message": "",
        "status": "healthy",
        "description": "Analyzes sleep period",
        "timestamp": "2025-11-01T17:01:27.317609+00:00"
      },
      "analyzeSleepRight": { "...": "same shape" },
      "calibrateLeft": { "...": "same shape" },
      "calibrateRight": { "...": "same shape" },
      "pumpLeft": { "...": "same shape" },
      "pumpRight": { "...": "same shape" }
    },
    "sensorTemps": {
      "ambient": 2250,
      "heatsink": 3120,
      "left": 2410,
      "right": 2380,
      "lastUpdated": "2026-04-26T10:12:34Z"
    }
  }
}
```

`sensorTemps` here holds raw readings in hundredths of a degree Celsius from
the biometrics service; `/api/deviceStatus` converts them.

### POST

Changes the Biometrics switch or a job's state; send only the fields you want
to change. Returns the full updated services object.

- Turning `biometrics.enabled` off stops and disables the biometrics stream
  service, and turning it on starts it. The switch is saved only once the
  service command has worked.
- The biometrics jobs also post here to report their state. A job `message`
  longer than 4,000 characters is shortened to its start and end.

Errors:

- `409` with `{ "error": "..." }`: an update, rollback or switch is running.
- `500`: the service command could not run, for example when
  [biometrics was never installed](../biometrics/BIOMETRICS.md#turning-it-on)
  and the stream service does not exist.

#### Request body

```json
{ "biometrics": { "enabled": false } }
```

## `/api/services/firmware`

Readings the biometrics service takes from the Pod's firmware records, kept in
memory. The flags named here are under `features` in `/api/settings`.

### GET `/api/services/firmware`

Returns the current snapshot: `availability`, `targets` and `water` per side,
`cooling`, `taps`, `incidents`, `sensorFresh`, `interrupted` and `reported`.

### GET `/api/services/firmware/taps/export`

Returns tap candidates as a `tap-diagnostics.json` download. `404` while
`tapDiagnostics` is off.

### POST `/api/services/firmware/cooling/acknowledge`

Dismisses a cooling warning. Returns `204`.

- Body: `{ "side": "left", "since": <number> }`. Any other body returns `400`.
- `404` while `coolingWarning` is off.

### POST `/api/services/firmware`

Used by the biometrics service to send records. It answers only requests from
the Pod itself (`403` otherwise).

## `/api/serverStatus`

### GET

Returns the state of each part of Nightstand. Each entry is
`{ name, status, description, message, timestamp? }`, where `status` is one of
`not_started`, `started`, `healthy`, `restarting`, `retrying`,
`waiting_for_data` or `failed`.

The full response is cached for 15 seconds. Concurrent requests share one
refresh, including the database integrity check. Reading status writes
`servicesDB.json` only when stream health changes.

Entries that are not always there:

| Entry | Present |
| --- | --- |
| `analyzeSleep*`, `biometricsCalibration*`, `biometricsStream`, `pumpHealth*` | While biometrics is on. `biometricsInstallation` is always present. |
| `rhythmsSchedule` | While `features.rhythms` is on |
| `sensorSource` | While biometrics is on and the stream has reported its source |
| `coverHealth` | Once the newest RAW file has held `capSense2` records; absent on Pods that write `capSense` |
| `firmwareHealth` | While `features.firmwareHealth` and Biometrics are on |

What some entries mean:

- **`biometricsStream`** reads `failed` when the stream has not reported for 5
  minutes.
- **`database`** runs a quick integrity check. When migrations this version
  ships were never applied, it is `failed` and carries `unappliedMigrations`,
  the migration names.
- **`rhythmsSchedule`**: its `message` gives the number of jobs the last
  rebuild planned, that no time zone is set, which side could not be planned,
  or why the weekly schedule is running instead.
- **`waterTank`** is `healthy` while the tank sensor reads ok and `failed` once
  it has read low for about 30 seconds; its `timestamp` is when the current
  state began. It stays `not_started` until the first reading.
- **`buttonMonitor`**:
  - `healthy` with the message
    `Off in Settings > Bed and sides > Cover buttons` while
    `features.coverButtons` is off.
  - `healthy` when on, while the newest RAW file in the RAW folder
    (`/persistent`, or `/run/nightstand-raw` while Keep raw sensor data in
    memory is on) was written in the last 15 seconds.
  - `failed` with the reason otherwise: no RAW file, a file that stopped
    growing, or a click that could not be applied.
- **`sensorSource`** (Sensor source) is always `healthy`; its `message` says
  whether sleep tracking reads RAW files (and from which folder) or a NATS
  stream, with the stream's details.
- **`coverHealth`** (Cover sensors) is checked once a minute:
  - `failed` when one side has sent only `-1` values for 10 minutes while the
    other side reported in the last 2 minutes, or when both sides have. The
    entry carries `coverRestore: { available, note }`: whether the
    `coverHealth` job would run now, and if not, why.
  - `waiting_for_data` when no records arrived for 5 minutes.
  - `healthy` otherwise.
- **`bootRescue`** reads `/run/nightstand-boot-settings.json`, which the health
  check rewrites from `fw_printenv` when it is over an hour old:
  - `healthy` while `bootdelay` is -1 or above and the boot slots match.
  - `failed` when `bootdelay` is -2 or below or the boot slots differ (both
    messages when both hold).
  - `not_started` when the file is missing or the settings could not be read.
- **`firmwareHealth`** is `failed` for a recent firmware warning or interrupted
  sensor readings, `waiting_for_data` with no recent readings, and `healthy`
  otherwise.
- **`hardwareWatchdog`** is always `healthy`; its message says whether the
  watchdog is on (30 s), off on this Pod, turned off by hand, or off because
  its first try did not finish.

#### Response

```json
{
  "alarmSchedule": { "name": "Alarm schedule", "status": "healthy", "description": "", "message": "" },
  "database": { "name": "Database", "status": "healthy", "description": "Connection to SQLite DB", "message": "" },
  "express": { "name": "Express", "status": "healthy", "description": "The back-end server", "message": "" },
  "franken": { "name": "Franken sock", "status": "healthy", "description": "Socket service for controlling the hardware", "message": "" },
  "frankenMonitor": { "name": "Franken monitor", "status": "healthy", "description": "Handles gestures and monitoring the status", "message": "" },
  "buttonMonitor": { "name": "Cover buttons", "status": "healthy", "description": "Reads ignored cover clicks from the RAW files", "message": "Off in Settings > Bed and sides > Cover buttons", "timestamp": "2026-09-20T18:04:11-07:00" },
  "jobs": { "name": "Job scheduler", "status": "healthy", "description": "Scheduling service for temperature changes, alarms, and maintenance", "message": "" },
  "bootRescue": { "name": "Boot rescue", "status": "healthy", "description": "Whether serial rescue still works", "message": "Serial rescue is available (bootdelay 2)." },
  "hardwareWatchdog": { "name": "Hardware watchdog", "status": "healthy", "description": "Restarts the Pod within about 30 seconds if its system freezes.", "message": "Hardware watchdog on (30 s)." },
  "logger": { "name": "Logger", "status": "healthy", "description": "Logging service", "message": "" },
  "powerSchedule": { "name": "Power schedule", "status": "healthy", "description": "Power on/off schedule", "message": "" },
  "primeSchedule": { "name": "Prime schedule", "status": "healthy", "description": "Daily prime job", "message": "" },
  "rebootSchedule": { "name": "Reboot schedule", "status": "healthy", "description": "Daily system reboots", "message": "" },
  "systemDate": { "name": "System date", "status": "healthy", "description": "Whether or not the system date is correct. Scheduling jobs depend on this.", "message": "" },
  "temperatureSchedule": { "name": "Temperature schedule", "status": "healthy", "description": "Temperature adjustment schedule", "message": "" },
  "waterTank": { "name": "Water tank", "status": "healthy", "description": "Water level in the tank", "message": "", "timestamp": "2026-09-20T18:04:11-07:00" },
  "biometricsInstallation": { "name": "Biometrics installation", "status": "healthy", "description": "Whether or not biometrics was installed successfully", "message": "", "timestamp": "" },
  "biometricsStream": { "name": "Biometrics stream", "status": "healthy", "description": "Consumes the sensor data as a stream and calculates biometrics", "message": "", "timestamp": "2025-11-01T17:11:50.430377+00:00" },
  "analyzeSleepLeft": { "...": "same shape" },
  "analyzeSleepRight": { "...": "same shape" },
  "biometricsCalibrationLeft": { "...": "same shape" },
  "biometricsCalibrationRight": { "...": "same shape" },
  "pumpHealthLeft": { "...": "same shape" },
  "pumpHealthRight": { "...": "same shape" }
}
```

### GET `/api/serverStatus/alive`

Answers `204` with no body while the server and its event loop are running. It
reads and writes nothing, so the health check can ask every minute.

## `/api/logs`

### GET `/api/logs`

Lists the `.log` files in these folders, newest first. A name found in more
than one folder is listed once and read from the first.

1. `/persistent/nightstand-logs` (the update, rollback and revert logs)
2. `/persistent/free-sleep-data/logs`
3. `/var/log`

#### Response

```json
{ "logs": ["free-sleep-stream.log", "free-sleep.log", "sleep-analyzer.log"] }
```

### GET `/api/logs/:filename`

Streams a log file as server-sent events (`text/event-stream`): first its last
1,000 lines, then new lines as they are written. Each event is
`{ "message": "..." }`. The in-app log viewer uses it.

A name that is not a plain `.log` file name in those folders gets one event
saying the file was not found.

## `/api/storage`

### GET

Disk use of the data folder's partition (`df`), and what is using it: logs and
the RAW archive (`du`), and the SQLite files.

`flash` is the wear estimate of the storage the data folder is on, when that is
an mmcblk or sd device. A value the chip does not give is null, and every value
is null when it gives none.

| `flash` field | Meaning |
| --- | --- |
| `lifeTimeA` (fast area), `lifeTimeB` (main area) | 1 to 10 for 0 to 10% up to 90 to 100% of rated life used, and 11 past it |
| `preEolInfo` | 1 normal, 2 warning (80% of spare blocks used), 3 urgent (90%) |
| `writtenBytesPerDay` | The whole chip's write rate over the last hour, from the kernel's write counter sampled every 5 minutes |
| `writtenOverSeconds` | The window `writtenBytesPerDay` covers |

- `writtenBytesPerDay` and `writtenOverSeconds` are null until the server has
  30 minutes of samples.
- `flash` is missing before 3.7.0. Before 3.10.0 `writtenBytesPerDay` was an
  average since boot and `writtenOverSeconds` was missing.

#### Response

```json
{
  "mountPath": "/persistent/free-sleep-data/",
  "totalBytes": 31138512896,
  "usedBytes": 8388608000,
  "availableBytes": 22749904896,
  "usedPercent": 26.9,
  "breakdown": {
    "logsBytes": 15728640,
    "biometricsArchiveBytes": 4194304000,
    "databaseBytes": 52428800
  },
  "flash": { "lifeTimeA": 1, "lifeTimeB": 1, "preEolInfo": 1, "writtenBytesPerDay": 1430000000, "writtenOverSeconds": 3600 }
}
```

## `/api/memory`

### GET

System memory use, read from `/proc/meminfo` (or Node's `os.totalmem()` and
`os.freemem()` where that file does not exist, such as on a Mac).

#### Response

```json
{
  "totalBytes": 2058354688,
  "usedBytes": 891289600,
  "availableBytes": 1167065088,
  "usedPercent": 43.3
}
```

## `/api/metrics/server`

### GET

In-process server metrics, for debugging on the Pod
(`curl localhost:3000/api/metrics/server`).

#### Response (values are a snapshot)

```json
{
  "franken": {
    "commandLatencyMs": { "count": 8231, "p50": 18, "p95": 47, "avg": 20, "max": 210 },
    "timeouts": 0,
    "lastRoundtripAt": "2026-04-26T10:12:34.000Z",
    "queueDepth": 0
  },
  "ws": { "clientCount": 1 },
  "jobs": { "executions": { "ok": 28, "fail": 0 } },
  "uptimeSeconds": 7521,
  "memory": { "rssMb": 93, "heapUsedMb": 61 }
}
```

## `/api/calibration`

### GET

The capacitance sensor's calibration state for each side.

#### Response

```json
{
  "left": {
    "state": "calibrated",
    "summary": "Learned from a 45 min empty-bed window.",
    "quality": 0.92,
    "calibratedAt": 1745704351,
    "lastRunStatus": "ok",
    "capFormat": "capSense2"
  },
  "right": {
    "state": "none",
    "summary": "Not calibrated yet. This happens automatically once the sensors record a stretch of empty bed.",
    "quality": null,
    "calibratedAt": null,
    "lastRunStatus": null,
    "capFormat": null
  }
}
```

- `state` is one of:
  - `none`: no profile yet
  - `imported`: carried over from an earlier version by the migration tool,
    confidence unknown
  - `calibrated`: produced by an empty-bed run on this install
- `capFormat` is the capacitance record format the Pod writes, such as
  `capSense2` or `capSense`, from the newest calibration run that recorded
  one; `null` means none has been recorded yet.

## `/api/changelog`

### GET

Returns the installed `CHANGELOG.md` as entries for the in-app changelog. It is
parsed once per server process, since the file changes only when a new release
is installed.

#### Response

```json
{
  "entries": [
    { "version": "3.6.0", "date": "2026-10-04", "body": "### Added\n- ..." }
  ]
}
```

## `/api/otherSlot`

### GET

Says whether the hub's other boot slot has what the SSH access to the other
boot slot switch relies on. The app shows that switch only when `supported` is
`true` or the switch is already on.

- `null` means it could not tell yet, for example before the sudo rule is in
  place or in local development; it is asked again next time.
- A definite answer is kept for the life of the server process.

#### Response

```json
{ "supported": true }
```

## `/api/rawInMemory`

### GET

Says whether [Keep raw sensor data in memory](#keep-raw-sensor-data-in-memory)
can be offered on this Pod.

#### Response

- `supported`: `true`, `false`, or `null` when it could not be read.
- `reason`: `null`, or why it is not offered: `startScript`, `nats`,
  `biometrics`, `waiting`, `tooBig` or `lowMemory`.
- `natsFound`: whether a NATS sensor stream or its files have been found, even
  if records do not come from it now.
- `lastOff`: `{ at, reason }` or `null`.

## `/api/update`

Update, rollback and switch restart Nightstand, and schedules and alarms stop
for up to five minutes while they run. These answers apply to the update,
rollback and switch routes below, and to `update` and `reboot` in `/api/jobs`:

- `409` with a `message`: another update, rollback, switch or a reboot is
  already under way.
- `500` with a `message`: the operation could not be started, for example when
  its service or sudo rule is missing.

Update, rollback and switch are also refused with `409` while the bed may be in
use, unless the request sets `confirmInUse: true`:

```json
{
  "error": "A side is on. The bed keeps its current temperature, but schedules and alarms stop for up to five minutes.",
  "message": "A side is on. The bed keeps its current temperature, but schedules and alarms stop for up to five minutes.",
  "reasons": ["left-on"]
}
```

| `reasons` | Meaning |
| --- | --- |
| `left-on`, `right-on` | That side is on |
| `alarm-soon` | An alarm is due within 15 minutes |
| `status-unknown` | The bed's state cannot be read, which counts as in use |

`error` and `message` carry the same text. Just before the services stop, the
scripts check again unless the request was confirmed.

### GET `/api/update/in-use`

Returns `{ "reasons": [...] }`, the same reasons, empty when the bed is not in
use. The app reads it to decide whether to ask first.

### POST `/api/update`

Starts an update through `free-sleep-update.service`. Returns `204 No Content`
once the update has started, not once it has finished. The server stops and
starts again during the update; check the running version when it is back, or
read `/api/update/last-result`.

#### Request body

Optional. Any other key returns `400`.

- `targetVersion` is `MAJOR.MINOR.PATCH`. Without it, the updater installs the
  newest release allowed by the saved channel.
- `allowDowngrade` allows a version older than the one running.
- `confirmInUse` updates even while the bed [may be in use](#apiupdate).

```json
{ "targetVersion": "3.6.0", "allowDowngrade": false, "confirmInUse": false }
```

### GET `/api/update/last-result`

How the last update, rollback or switch ended, written by its script. Returns
`404` until one has been recorded.

#### Response

```json
{
  "runId": "...",
  "operation": "update",
  "outcome": "success",
  "from": "3.5.1",
  "to": "3.6.0",
  "message": "",
  "finishedAt": "2026-10-10T19:02:11Z"
}
```

- `operation` is `update`, `rollback` or `switch`.
- `outcome` is `success`, `up-to-date`, `stopped`, `rolled-back` or `failed`.

### GET `/api/update/rollback-info`

Whether an instant rollback is available (a `free-sleep-prev` tree kept by the
last update) and which version it would roll back to.

#### Response

```json
{ "available": true, "version": "3.5.1" }
```

### POST `/api/update/rollback`

Starts a rollback to the saved `free-sleep-prev` tree. Returns `204 No Content`
once it has started. Check the running version afterwards.

- It restores the application code and its firewall rules, not an earlier
  database or Eight Sleep's firmware.
- Body: optional, `{ "confirmInUse": true }`. Any other key returns `400`.

### POST `/api/update/switch-to-upstream`

Switches the Pod to upstream
[throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep),
keeping the data folder. Returns `204 No Content` once the switch has started.

- This is not a firmware reset or a return to Eight Sleep's software.
- Upstream has no button to return to Nightstand; use the migration tool.
- It installs the upstream commit recorded in `releases.json` when one is
  recorded, otherwise upstream's `main`.

Body: optional. Any other key returns `400`.

- `confirmInUse` (boolean).
- `target`, the upstream build to install:
  `{ commit, date, treeSha256, version }`, where `commit` is 40 hex characters,
  `date` is `YYYY-MM-DD` and `treeSha256` is 64 hex characters. The older form
  with only `commit` and `date`, and optionally `treeSha256`, is also accepted.

### POST `/api/update/revert-to-stock`

The old name of `/api/update/switch-to-upstream`, kept for apps from before the
rename. Same request, responses and behavior.

### POST `/api/update/prepare-to-stop`

Called by the update, rollback and switch scripts just before they stop the
server, after every check that could still cancel the operation. It answers
only requests from the Pod itself (loopback); any other address gets `403`.

Body: `{ "reason": "downgrade" }`, where `reason` is `downgrade`, `rollback` or
`revert`, and an optional `handBack` (default `true`). Anything else is refused
with `400`.

Always answers `204 No Content` once the work is done, including when the work
failed (the failure is logged). On a stock install running only the updater, it
does nothing.

**With either value of `handBack`** it clears the server's record of upcoming
alarms, so they are not reported as missed when this version comes back. With
`handBack: false`, which the scripts send when the next version continues
Rhythms sleeps itself, that is all it does.

**With `handBack: true`** it also prepares the Pod for a version that may not
know Rhythms or a schedule pause:

- A side running a Rhythms sleep is handed to the weekly schedule.
  - When the weekly schedule also has a night in progress, the Pod is told to
    stop at that night's end instead.
  - Otherwise the side stays on until the firmware off time it was last given
    for that sleep, and that sleep's remaining alarms do not ring once the
    server stops.
- When that sleep's alarm already rang and the weekly night still has an alarm
  ahead, `scheduleOverrides.alarm` on that side is set to
  `{ "disabled": true, "timeOverride": "", "expiresAt": <the weekly night's end> }`.
- A paused side whose weekly night (in progress, or starting within a day) has
  its last alarm still paused when due gets the same override, expiring at that
  night's end, because older versions ignore a pause.
- A side that already has an unexpired alarm override is left alone.

These overrides stay in `settingsDB.json` for the next version, which skips
that side's weekly alarms until they expire.

## WebSocket, `/ws/events`

A live push channel. The app uses it instead of polling device status. Connect
with a browser `WebSocket`; no library is needed. The
[Origin filter](#who-can-connect) applies, and a refused origin gets `403`.

```
ws://<POD_IP>:3000/ws/events
```

### Frame format

Every frame is a JSON envelope:

```json
{ "channel": "device-status", "payload": { }, "ts": "2026-04-26T10:12:34.000Z" }
```

On connect, the server first sends one
`{ "channel": "hello", "payload": { "ts": "...", "server": "nightstand", "version": "3.12.0" } }`
frame.

- `server` and `version` were added in 3.12.0; a client can use them to check
  what it is talking to.
- No status snapshot follows, so read `GET /api/deviceStatus` once after
  connecting.

### Channels

| Channel | When it is sent | Payload |
|---|---|---|
| `device-status`  | The gesture monitor reads the bed every 2 seconds and sends the status when anything in it changed (temperature, `isOn`, water level and so on) | The full status, the same shape as `GET /api/deviceStatus` plus each side's `taps` |
| `service-health` | An entry in `/api/serverStatus` changes (Franken monitor health, job scheduler status, water tank) | Only the entries that changed |
| `job-event`      | A scheduled job starts, succeeds or fails (alarms, temperature changes, prime, sleep analysis, calibration) | `{ jobName, status: "started" \| "ok" \| "fail", message? }` |
| `presence`       | A side is first observed, or someone gets in or out. Heartbeats of the same state send nothing | `{ side, present }` |
| `tap`            | A side's tap counter moves, once per press group, whether or not an action is set | `{ side, gesture: "doubleTap" \| "tripleTap" \| "quadTap" }` |
| `button`         | A cover button press is read. `source: "record"` comes from the Pod's button records and needs Biometrics. `source: "log"` comes from the firmware log while Cover buttons or a center button action is on, and arrives 15 to 25 seconds late | `{ side, button: "top" \| "middle" \| "bottom", clicks, source }` |

- A Pod 5 hub also reports a cover press as a tap, so one press can send a
  `tap` frame and a `button` frame.
- Frames are sent as the Pod reports them and are not merged.
- A press older than 30 seconds is not sent.

### Heartbeat

The server pings every 15 seconds and drops sockets that did not answer the
previous ping. Browsers answer pings on their own.

### When disconnected

The app's `app/src/api/eventStream.ts` reconnects with exponential backoff,
up to 30 seconds. While disconnected, its React Query hooks fall back to
their own HTTP polling.
