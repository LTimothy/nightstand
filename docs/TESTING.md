# Testing

What has been tried on a real Pod, what hasn't, and what the automated tests
check. I update it at each release.

[Hardware checks](#hardware-checks) ·
[Reports from other owners](#reports-from-other-owners) ·
[Known gaps](#known-gaps) ·
[Automated tests](#automated-tests) ·
[Running the tests](#running-the-tests-yourself)

## Hardware checks

CI can't test hardware, so these checks are made by hand.

| When | Pod | Version | What was checked | Result |
| --- | --- | --- | --- | --- |
| Since July 2026 | Pod 5 | each release | Nightly use by me, with two sleepers | in use |
| December 2026 | Pod 5 | 3.13.4 | Four nights of use, and two one-time alarms with the bed empty | Both alarms rang on time. I dismissed one in the app and stopped one from Home Assistant. |

### Reports from other owners

I haven't checked these. Each is an owner's report in an issue or pull
request.

| Pod | Report | Where |
| --- | --- | --- |
| Pod 3 (SD card) | One owner installed it in September 2026. Fixes in 3.3.1, 3.3.2 and 3.5.1 came from their reports; they confirmed only 3.3.1. | [#1](https://github.com/LTimothy/nightstand/issues/1) |
| Pod 3 | One owner on 3.6.1 and later sent three changes based on that Pod's data. | [#11](https://github.com/LTimothy/nightstand/pull/11), [#12](https://github.com/LTimothy/nightstand/pull/12), [#18](https://github.com/LTimothy/nightstand/pull/18) |
| Pod 4 | One owner updated from 3.7 to 3.10. | [#16](https://github.com/LTimothy/nightstand/issues/16) |
| Pod 4 hub with a Pod 5 cover | One owner runs their own build based on 3.4.1. | [#3](https://github.com/LTimothy/nightstand/pull/3), [#4](https://github.com/LTimothy/nightstand/pull/4), [#5](https://github.com/LTimothy/nightstand/pull/5) |
| Pod 5 | Three owners report a working install: one with a Pod 4 cover, one after replacing the hub's factory firmware. | [#8](https://github.com/LTimothy/nightstand/issues/8), [#13](https://github.com/LTimothy/nightstand/issues/13), [#19](https://github.com/LTimothy/nightstand/issues/19) |

### Not tested on hardware by me

- Pod 3, Pod 4 and Pod 6.
- Any adjustable base.
- Newer firmware that writes sensor data only to a local stream.

### Checks on my Pod 5

These results cover one Pod 5 only. An empty last column means no other gap
was noted. I backed up the application and database to my computer and
rehearsed the restore before changing anything.

**Temperature and schedules**

| Check | What happened | Remaining gap |
| --- | --- | --- |
| Each side on and off | Both sides followed the controls, including the final check. | Controls with an empty database were not run. |
| Firmware off timers with the server stopped | A Rhythms night and a weekly night turned the side off about 5 minutes after the scheduled off time. "When I get up" turned it off about 15 minutes after the scheduled off time. | The 12-hour timer for a side turned on by hand was not observed. |
| "When I get up" with someone in bed | The side stayed on while I was in bed and turned off after I got up. | |
| Pause resume | Ending a pause during the night resumed the side under Rhythms and the weekly schedule. Ending a weekly pause early also resumed it. | Pause expiry outside the night has automated tests only. |
| Change pause | Changing the end saved once, with no power-on in between. | |
| Weekly power logging | Power-on was logged by name for a weekly night. | Power-off logging has automated tests only. |

**Alarms**

| Check | What happened | Remaining gap |
| --- | --- | --- |
| Alarm taps and dismissal reading | The firmware handled double and triple taps during an alarm without changing the gesture counters, so the configured alarm tap action had no effect. In a later check, a double tap stopped a Nightstand alarm, its `dismissAlarm` counter rose, and Nightstand cleared its ringing state and logged the dismissal. | Timestamp units remain unverified. The app's Dismiss command was used once later, on 3.13.4. |
| One-time alarm while the server was stopped | After restart, Nightstand reported the alarm as missed because it had not been running. | Other missed-alarm reasons have automated tests. |

**Updates, rollback and recovery**

| Check | What happened | Remaining gap |
| --- | --- | --- |
| Update, downgrade, rollback and roll forward | Each completed with settings and schedules intact. A wrong checksum was refused. | Install in the release list was partly covered: the downgrade used the app, while some update requests used the API, as the button does. An update from 3.5.1 cannot check a release checksum. |
| Rollback while a side is on | The server refused without confirmation, and the app showed the warning and cancelled without starting. | Not every update and switch warning was tried. |
| Free-space refusals | With the required space raised for the check, updates refused on either partition and the switch to upstream refused on the data partition. | The disks were not filled. The fork switch itself was not run. |
| Boot recovery after an interrupted update | A reboot with no marker did nothing. A hand-set marker cleared after the health check. After a power cut a few seconds after the server stopped for an update, the previous install came back healthy; recovery ran once about 40 seconds after power returned and cleared the marker. | The cut landed before the tree move. A cut during the move itself is covered only by automated tests. The interrupted update recorded no result, so the app's last result stayed at the previous run. |
| Installer operation lock | The installer refused before downloading or changing anything while a test process held the operation lock. | The competing operation was simulated. |
| Operation lock after reboot | Boot recreated the lock file with the expected owner and permissions. | |
| `fs-reset` and data restore | Nightstand restarted with empty settings and Biometrics off, and read temperatures from the bed. I restored the data and checked the controls afterwards. | Controls on the empty database were not run. The stream's autostart needed enabling by hand after that restore; the later service reconciliation check passed. |

The update checks used a local HTTPS test proxy serving the release candidate
and older releases. They checked the update logic, not the public GitHub
download path, redirects or caching.

**Services and watchdogs**

| Check | What happened | Remaining gap |
| --- | --- | --- |
| Server crash and hang | A killed server restarted within 15 seconds. The health check restarted a hung server. | |
| Health check during an update or a deliberate stop | It left the server alone. | |
| Hardware watchdog | I checked setup, removal, persistence across a reboot and recovery from a deliberate freeze. The frozen Pod reset after about 34 seconds. | Setup ran by hand using the fallback for a kernel without watchdog sysfs. An update preserved a pre-existing watchdog setting; automatic arming from an off state was not checked. |
| Biometrics service | The stream service followed the Biometrics setting, including after a server restart and reboot. | |
| Overnight health after the checks | The schedules and services were healthy the next morning, with no missed alarms. | |

**Not run**

- **Network watchdog Wi-Fi recovery** (see [Known gaps](#known-gaps)).
- **Switch to upstream free-sleep and back.** The full switch has only
  simulated runs.

## Known gaps

- **Other models.** I have no Pod 3, Pod 4 or Pod 6. Changes for them are
  checked only by the tests here and, sometimes, by an owner.
- **Adjustable base.** I have none. The app's base screen is tested against
  the demo, and the server code that talks to a base is tested only with
  Bluetooth faked.
- **Script failures.** Paths not listed in the
  [hardware checks](#checks-on-my-pod-5) are tested only on copies on a
  computer, with the Pod's commands replaced.
- **Firewall.** The script is checked for the rules it writes, not with real
  network traffic.
- **Wi-Fi recovery.** Whether a network watchdog restart brings the Pod's
  Wi-Fi back isn't confirmed.
- **Dismissing alarms.** The app's Dismiss command has stopped one ringing
  alarm on my Pod 5. Dismissing with both sides ringing has not been checked.
- **Browsers.** Firefox isn't tested, WebKit (Safari's engine) runs only a
  phone-size subset and the layout check, and the browser tests use the
  demo's mock data, not a live Pod.
- **Sleep numbers.** The Biometrics tests check that the code does what it was
  designed to do with fixed inputs, not whether its numbers are right; see
  [VALIDATION.md](VALIDATION.md). The newer vitals estimators' memory and CPU
  use was measured on a computer, not on a Pod.
- **Few users.** Few people run Nightstand, so the lack of problem reports
  says little.

## How a release becomes stable

A release starts on the beta channel and runs on my own Pod 5 before I mark
it stable. A change for another model is confirmed by an owner of that model
or marked unconfirmed in the changelog.

## Automated tests

Counts are approximate. Each release's notes link its CI run, with exact
results.

| Suite | Tool | About | What it covers | Runs on |
| --- | --- | --- | --- | --- |
| Server | node:test | 4,100 tests | Scheduling, Rhythms and Smart Schedule, alarms and missed alarms, the firmware's own off timers, the connection to the Pod's hardware, the API, the database and its migrations, suggestions from hand changes, and the shell scripts (below) | Node 24 |
| App | Vitest | 2,200 tests | Screens and flows against the same mock data as the demo | Node 24, jsdom |
| Biometrics | pytest | 1,100 tests | Presence, sleep records, calibration and the vitals estimators, with fixed inputs and pinned results | Python 3.9 and 3.10 |
| Browser | Playwright | 650 tests, plus 40 screenshot comparisons (24 theme, 16 layout) | The demo build at phone, tablet and laptop sizes | Chromium; WebKit for a subset |
| Scripts | node:test, Python unittest, shellcheck | included in the server count, plus 260 Python tests | Install, update, rollback, fork switch, reset, firewall, watchdog and health-check scripts, run against throwaway copies with the Pod's commands replaced | bash, Python 3 |

Python runs on 3.9 and 3.10 because Pods use them: 3.9 on a Pod 3 set up with
an SD card, 3.10 on the others.

### What the browser tests check

They drive the demo, which has no Pod behind it, in headless Chromium, with a
phone-size subset in WebKit. The main Chromium project uses Asia/Tokyo, not
the demo's time zone, so a check that only passes in Pacific time fails. The
layout sweeps and WebKit use America/Los_Angeles.

- **Bed screen states.** 13 states at seven sizes, from a 320 pixel phone to a
  1280 pixel laptop. Each keeps its controls where the "on" state has them,
  never scrolls sideways, and keeps every control at least 44 pixels each
  way. The states are on, off, cooling, at the warmest setting, at zero,
  waiting for you to get up, the same with a stale presence report, paused,
  away, in Fahrenheit, a change still saving, the Pod not answering, and
  loading.
- **Each look.** For each of the three looks in Settings > Bed and sides >
  Theme:
  - Bed, Schedule, Sleep and Settings fit the screen at phone and desktop
    width and keep 44 pixel targets.
  - Bed fits a 320 pixel phone, the research sheet fits, and fonts load from
    the app's own address.
  - 24 more screenshot comparisons (three looks, four screens, two sizes) run
    only on Linux, in CI's Playwright image, because fonts render slightly
    differently elsewhere.
- **Privacy.** While it opens the demo's screens and dialogs, a test fails if
  the app requests anything but its own address and two files on GitHub: the
  release list and the changelog. Another checks that fonts and styles load
  without contacting any other site.
- **Flows.** Alarms and missed alarms, schedules and Rhythms, pausing,
  temperature, the update and roll back dialogs, keyboard use, logs and
  settings.

### What the script tests check

The tests run the scripts on a computer against throwaway folders, with
commands such as `systemctl` and `iptables` replaced by fakes that record what
they were asked. The usual check is that the Pod is left with one working
version and its services running.

They simulate:

- an update killed partway, or an interrupted swap of the old and new versions
- boot recovery with an update marker
- a slow restart, or a service that won't stop
- a full disk or a bad download
- competing operations taking one lock

Shellcheck runs over every script and fails CI on any error.

## What CI runs and when

[CI](https://github.com/LTimothy/nightstand/actions/workflows/ci.yaml) runs
on every pull request and every push to `main` and `dev`:

- the server, app and Python tests (Python on 3.9 and on 3.10),
- the browser tests against a fresh demo build,
- lint for the server and app, and shellcheck for the scripts,
- a build of the server and app, and a check that the committed bundles
  match the source. Pods install those bundles, so on `main` a mismatch
  fails the run.

After each deploy of the [demo](https://ltimothy.github.io/nightstand/), a
separate smoke test opens it at phone widths.

## Running the tests yourself

From the repository root, with Node 24 and Python 3.9 or newer:

```bash
(cd server && npm ci && npm run generate && npm test)
(cd app && npm ci && npm test)
pip install -r scripts/python/requirements.txt pytest
python3 -m pytest biometrics/__tests__/ -q
python3 -m unittest discover -s scripts/tests
(cd app && npx playwright install chromium webkit && npm run build:demo && npx playwright test)
```

None of these commands contacts a Pod. The app tests need the server's
packages. The screenshot comparisons skip themselves off Linux.

## Upstream switch publication gate

Before publishing any `upstreamSwitchV2` target, the Linux VM checks and then
an explicitly authorized hardware round trip must pass. Both are still
pending. The checklists are in
[RELEASING.md](RELEASING.md#publishing-an-upstream-switch-target).
