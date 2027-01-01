# Integrations

Nightstand serves the free-sleep HTTP API on port 3000, for Home Assistant,
Homebridge or your own scripts.

> [!WARNING]
> There is no login: anyone who can reach the API can control the bed and read
> its data. Keep it on a trusted network. For remote access, see
> [Tailscale](REMOTE_ACCESS.md).

- [Home Assistant](#home-assistant)
- [Homebridge](#homebridge): turn off `keepAlive` first
- [Scripts and request shapes](#scripts-and-request-shapes), with examples
- [Scheduling and automation behavior](#scheduling-and-automation-behavior):
  how an automation can change a scheduled night
- [Differences from upstream free-sleep](#differences-from-upstream-free-sleep)
- [Every route](../server/API.md), in the API reference

## Home Assistant

Use [hass-nightstand](https://github.com/LTimothy/hass-nightstand), a Home
Assistant integration for Nightstand 3.12.0 or newer, forked from
[Maarten Zuidhoorn](https://github.com/Mrtenz)'s
[hass-free-sleep](https://github.com/Mrtenz/hass-free-sleep). It takes pushed
updates and also polls every 30 seconds. Its README has the install steps.

### Community integrations

Point each at the Pod's address and port 3000. The checks come from reading
their source and local route tests, not a Home Assistant or hardware session.

| Integration | Checked source | Notes for Nightstand |
|---|---|---|
| [Mrtenz/hass-free-sleep](https://github.com/Mrtenz/hass-free-sleep) | [ddf0c5e](https://github.com/Mrtenz/hass-free-sleep/commit/ddf0c5e) | Power, temperature, LED, priming, presence and vitals summary requests match. Its README schedule examples need the complete alarm object and a temperature record, as shown under [Weekly alarms](#weekly-alarms). |
| [DaSonOfPoseidon/free-sleep-ha](https://github.com/DaSonOfPoseidon/free-sleep-ha) | [b390441](https://github.com/DaSonOfPoseidon/free-sleep-ha/commit/b390441) | Leave the Sentry switch disabled. Temperature durations cannot exceed 720 minutes. The format selector needs to accept `level`. |
| [NylonDiamond/free-sleep-hacs](https://github.com/NylonDiamond/free-sleep-hacs) | [d6328cc](https://github.com/NylonDiamond/free-sleep-hacs/commit/d6328cc) | Date queries need URL encoding in UTC and positive-offset zones. An unknown tap action must be shown as unknown: the default quad tap is `base_control`, not decrease temperature. |

Two more notes on Mrtenz's integration:

- **Water problem sensor:** it treats `waterLevel` as a boolean, but the API
  returns the strings `"true"` and `"false"`, and `"false"` is truthy. Compare
  the string, or use `GET /api/serverStatus`: `waterTank.status == "failed"`
  means the tank has read low for about 30 seconds.
- **Update entity:** it compares Nightstand's version with upstream
  free-sleep's separate releases. Use Settings > Software for updates, or
  point a client at
  [Nightstand's version](https://github.com/LTimothy/nightstand/blob/main/server/src/serverInfo.json)
  and [release list](https://github.com/LTimothy/nightstand/blob/main/releases.json),
  as [seanpassino's fork](https://github.com/seanpassino/hass-free-sleep/commit/e67278f)
  does for the version.

An integration's Install action can receive `409` while the bed may be in use.

## Homebridge

[caseyWebb/homebridge-free-sleep](https://github.com/caseyWebb/homebridge-free-sleep)
has matching power, temperature, LED, away mode and test alarm requests, but
needs the two settings below.

### Turn off keepAlive

> [!WARNING]
> With keepAlive on, which is the plugin's default, a side can stay on for 12
> hours if the server stops before the scheduled off time.

Set `"keepAlive": false` in the plugin's platform configuration, then restart
Homebridge. Keep the other platform settings:

```json
{
  "platform": "FreeSleep",
  "keepAlive": false,
  "occupancySource": "none"
}
```

Whenever an on side, including one Nightstand's schedule turned on, has under
30 minutes left, keepAlive posts `secondsRemaining: 43200`, a new 12-hour
timer
([source](https://github.com/caseyWebb/homebridge-free-sleep/blob/8f92a83/src/pod/keepAlive.ts)).
That replaces the firmware off timer Nightstand set for the end of the sleep,
which turns the side off if the server has stopped.

### Leave occupancySource at none

At [8f92a83](https://github.com/caseyWebb/homebridge-free-sleep/commit/8f92a83),
the plugin can't read two responses. Leave `occupancySource` set to `"none"`
until it is fixed:

- Its services parser requires `sentryLogging`, which Nightstand removed. So
  occupancy polling does not start.
- Its vitals parser requires string timestamps; Nightstand sends epoch seconds
  as numbers, which `occupancySource: "vitals"` can't read.

### Alarm events

The plugin predicts alarms from the legacy first alarm only. Later, one-time
and Rhythms alarms miss its fast polling window, so a short alarm can be
missed as a HomeKit event.

Integrations can watch [WebSocket events](../server/API.md#websocket-wsevents)
instead, the push channel asked for in
[caseyWebb's issue 23](https://github.com/caseyWebb/homebridge-free-sleep/issues/23).

## Scripts and request shapes

Replace `<pod-address>` with your Pod's address:

```sh
curl --fail-with-body 'http://<pod-address>:3000/api/deviceStatus'
curl --fail-with-body -X POST 'http://<pod-address>:3000/api/deviceStatus' \
  -H 'Content-Type: application/json' -d '{"left":{"targetTemperatureF":75}}'
curl --fail-with-body -X POST 'http://<pod-address>:3000/api/deviceStatus' \
  -H 'Content-Type: application/json' -d '{"left":{"isOn":false}}'
```

- Send JSON bodies with `Content-Type: application/json`.
- Successful `POST /api/deviceStatus` returns `204` with no body. Settings,
  schedules and services writes return `200` with the updated object. Check
  the status code before parsing JSON.
- Do not retry an alarm start blindly.
- `GET /api/deviceStatus` makes a live hardware round trip. For a liveness
  check, use `/api/serverStatus/alive`, which returns `204`.

### Temperatures

- Temperatures on the wire are Fahrenheit, even when the display uses Celsius
  or `level`.
- A float `targetTemperatureF` is accepted but may read back as a nearby whole
  Fahrenheit value after firmware rounding. `targetTemperatureLevel` is not
  accepted.
- `currentTemperatureLevel` is a read-only raw firmware level; posting it is
  accepted but ignored. It and `currentTemperatureF` are left out while the
  Pod reports no current reading for that side.
- The optional Pod 5 target labels change only the app: the API stays on the
  55 to 110 scale and can report 83 where the app shows 81°F.

### Weekly alarms

Fetch the stored alarm, merge your changes, then send the full alarm object:

```json
{
  "left": {
    "monday": {
      "alarm": {
        "time": "07:00",
        "enabled": true,
        "vibrationIntensity": 100,
        "vibrationPattern": "double",
        "duration": 60,
        "alarmTemperature": 82
      },
      "temperatures": { "22:00": 75, "06:30": 82 }
    }
  }
}
```

- **Writing `alarm`** (legacy) updates only the first item of `alarms`,
  including when it sets `enabled` to false.
- **Writing `alarms`** replaces the entire array; `alarms: []` clears every
  alarm for that day. When both fields are sent, `alarms` wins.
- **Reading `alarm`** shows only the first item, even a disabled one. Read
  `alarms` for the whole day.

### Metrics

Encode metric dates, for example with Python's `urllib.parse.urlencode` or
JavaScript's `URLSearchParams`: a literal `+` decodes as a space, so `+00:00`
must be sent as `%2B00%3A00`. Dates must be ISO 8601 and `side` must be `left`
or `right`. Each metrics route has its own default and largest range; see
[server/API.md](../server/API.md).

## Scheduling and automation behavior

### While Rhythms is on

Turn off entities or automations that write `/api/schedules`, and edit plans
through the app or the [Rhythms API](../server/API.md#apirhythms).

If an integration changes the weekly power, temperature or alarm schedule,
`/api/rhythms` reports `fingerprint-mismatch` and Nightstand falls back to the
weekly schedule. Saved rhythms and the feature flag stay, and the app asks
which schedule to use.

Choose the weekly schedule in the app to keep the change, or Rhythms (or call
`POST /api/rhythms/enable`) to go back. Do not re-enable it from an automation
that also edits weekly schedules.

### Other controls that affect a night

- **Turning on and off:** `isOn: true` starts a 12-hour timer. Turn off with
  `isOn: false`; `secondsRemaining: 0` is accepted but does not turn a side
  off.
- **Manual temperature writes** can pause weekly temperature changes for 12
  hours when a scheduled change is within three hours, or hold the Smart
  Schedule curve. Repeated writes can extend a hold. A write with only `isOn`,
  or with `isOn: true` and the temperature scheduled now, does not count.
- **Presence auto-off**, with Biometrics enabled and a live stream, can turn a
  side off after 45 minutes without presence outside a scheduled sleep, so a
  long preheat may end before someone gets in.
- **Suggestions from your changes**, while on, counts any app's temperature
  write during a Rhythms sleep as a hand change and can suggest it.
- **Away mode:** when either side is in away mode, a one-side device-status
  write can control both sides.
- **Vibration:** `rise` falls back to `double` on unsupported hardware.
- **Tap counters** come only through WebSocket status events, not
  device-status reads.
- **Presence** with no observation timestamps is unobserved, not proof of an
  empty bed.

## Differences from upstream free-sleep

Compared with upstream 3.0.3. Unknown request fields usually get `400`;
clients should ignore extra response fields.

| Surface | Nightstand behavior |
|---|---|
| `POST /api/deviceStatus` | `secondsRemaining` is a whole number from 0 to 43200; LED brightness is whole 0 to 100; settings `v`, `gainLeft`, `gainRight` are whole 0 to 2147483647. Read-only status fields are tolerated and ignored. |
| Temperature display | Settings adds `temperatureFormat: "level"`. It is display only; `targetTemperatureF` stays Fahrenheit. `targetTemperatureLevel` gets `400`, also on current upstream after its revert. |
| `POST /api/settings` | Strict deep partial. Adds `alarmsEnabled`, `oneOffAlarm`, `scheduleOverrides.pause`, `rawArchiveRetentionDays`, `updateChannel`, `features`, and tap types `base_control` and `set_temperature`. `taps.logoDouble` is a boost setting, not a gesture: it has no type. Invalid or past pauses get `400`. Changing `features.rhythms` here gets `409`. |
| `POST /api/schedules` | An alarm must have all six fields. Up to 10 alarms and 48 temperature entries per day, with stored oversized days allowed to shrink. Alarm duration is 1 to 300 seconds. Legacy writes preserve later alarms. |
| `POST /api/alarm` | Duration is 1 to 300 seconds. Waits for the start command. Without `force: true`, an away side, or an off side unless `features.alarmsWhenOff` is on, does not start and returns `503` with `error.message`, rather than upstream's silent `200`. Hardware start failures also return `503`. |
| `POST /api/execute` | `TEMP_LEVEL_*` takes a plain whole number from -100 to 100; `*_TEMP_DURATION` takes 0 to 43200. Other supplied arguments must be strings. Use the validated device-status route for normal controls. |
| `/api/services` | No `sentryLogging`. Posting it gets `400`. Additional job keys and status values may appear. |
| Metric reads | Strict ISO dates and side validation, bad queries get `400`. Vitals and movement timestamps are numeric epoch seconds. Sleep record dates are ISO strings. Vitals and movement rows default to 24 hours and accept at most 7 days. Sleep reads with neither `startTime` nor `endTime` cover the last 90 days. |
| Origin filter | A refused browser origin gets `403`. See the current [API allowlist](../server/API.md). Clients without an Origin header must use an IP address, a local name such as `eight-pod.local`, a Tailscale `.ts.net` name, or the host of `ALLOWED_ORIGIN` (`403` otherwise); this is not authentication. |
| Request bodies | JSON content type required (`415`), malformed JSON (`400`), body over 100 kB (`413`). Prototype-related keys are refused in settings, schedules and services (`400`). |
| `POST /api/jobs` | Reboot and update together get `400`; duplicate queued analysis or calibration gets `409`. Update gets `409` if a side is on, an alarm is due within 15 minutes, or state cannot be read. Reboot has no bed-in-use gate. |

[`integrationsContract.test.ts`](../server/src/routes/integrationsContract.test.ts)
covers these shapes against a temporary database with hardware and privileged
operations substituted. It does not verify device behavior or the clients'
full UI flows.
