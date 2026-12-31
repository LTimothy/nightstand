<p align="center">
  <img src="docs/free-sleep-icon-rounded.svg" width="88" alt="Nightstand">
</p>

<h1 align="center">Nightstand</h1>

<p align="center"><b>Local control for Eight Sleep Pods, without the Eight Sleep app or membership.</b></p>

<p align="center">
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <a href="https://github.com/LTimothy/nightstand/releases/latest"><img src="https://img.shields.io/github/v/release/LTimothy/nightstand?label=stable" alt="Newest stable release"></a>
  <a href="https://github.com/LTimothy/nightstand/releases"><img src="https://img.shields.io/github/v/release/LTimothy/nightstand?include_prereleases&label=beta" alt="Newest release, including betas"></a>
  <a href="https://github.com/LTimothy/nightstand/actions/workflows/ci.yaml"><img src="https://github.com/LTimothy/nightstand/actions/workflows/ci.yaml/badge.svg?branch=main" alt="CI"></a>
</p>

<p align="center">
  <img src="docs/hero.png" width="800" alt="The Bed, Schedule and Sleep screens of the Nightstand app, with sample data">
</p>

Nightstand runs on the computer inside an Eight Sleep Pod and gives you
temperature control, schedules and optional sleep estimates from a browser on
your home network. Installing it means opening the Pod and connecting a
serial cable. It's a personal fork of free-sleep (see
[Credits](#credits)), and I run it on my own Pod 5, the only model it has
been [tested on](#what-has-been-tested).

[Try the demo](https://ltimothy.github.io/nightstand/): every screen of the
app with sample data, following the published release.

Nightstand is not affiliated with, endorsed by, or supported by Eight Sleep,
Inc. "Eight Sleep" and "Pod" are used only to identify compatible devices.

## Before you install

Nightstand comes with no warranty (see [License](#license)).

> [!CAUTION]
> Pods on newer firmware can have a locked bootloader, which blocks
> installation. See [issue #6](https://github.com/LTimothy/nightstand/issues/6).

### Going back

- There is no tested way back to Eight Sleep's software on a Pod 5, and I'd
  ask you not to reset one for now. Eight Sleep's support page gives a reset
  for Pod 2 through Pod 5
  ([steps](INSTALLATION.md#going-back-to-the-eight-sleep-app)). I haven't
  tried it after an install on any model and haven't found anyone who has.
  After a reset the Pod updates its firmware, and newer firmware can lock the
  bootloader, so you may not be able to install Nightstand again.
- If the Pod stops booting, the serial cable gives you a root shell to
  repair it. That doesn't restore Eight Sleep's software, and neither does
  switching to free-sleep.
- The installer keeps a copy of each system file it changes
  ([how to put them back](INSTALLATION.md#what-installation-changes-on-the-pod));
  undoing them hasn't been tried on a Pod 5.

### What you give up

- A first install means opening the Pod's case, which Eight Sleep doesn't
  support and a firmware reset can't undo. It may affect your warranty and
  conflict with Eight Sleep's terms, so read both before you start.
- While Nightstand is installed, the Eight Sleep app, its membership
  features and firmware updates don't work on this Pod. Your account and
  membership continue until you change them with Eight Sleep. Some
  memberships include warranty coverage, so check yours first.

### What to expect

- Few Pods run Nightstand, so a lack of problem reports means little.
- Update, rollback, reset and boot recovery checks have run on my Pod 5,
  with gaps noted in the [testing guide](docs/TESTING.md#hardware-checks).
- The web app has no login. Any device that can reach the Pod can control
  it, read its sleep data, and install, roll back or replace its software.
- Eight Sleep's firmware still runs underneath and can upload raw sensor
  recordings to Eight Sleep unless the firewall rules are on
  ([installation step 19](INSTALLATION.md#19-add-firewall-rules-to-limit-internet-access);
  every update turns them on too).
- Alarms are vibration only and ring only while Nightstand is running.
  Scheduled alarms need the side on; a snoozed alarm rings even if the side
  was turned off. If Nightstand is stopped, restarting or updating, or the
  Pod doesn't answer within 3 minutes, the alarm is missed and the app shows
  which one and why. After a restart, a weekly schedule alarm still rings if
  Nightstand is back within 3 minutes of its time. Away mode and a paused
  schedule skip alarms without a notice, so keep another alarm until you
  trust your setup.
- A fresh install gets the newest release, often a beta, and stays on that
  channel until you choose Stable in Settings > Software.
- Sleep data are estimates from bed sensors, not medical measurements.

## If something goes wrong

### What does the bed do if Nightstand stops?

The Pod keeps each side at its last temperature and turns it off by itself a
few minutes after the scheduled off time. A side using
["When I get up"](docs/FEATURES.md#smart-schedule) goes off about 15 minutes
after its scheduled off time, or within about 15 minutes of Nightstand
stopping if it is already being kept on past it. One turned on by hand goes
off after 12 hours. Temperature changes and alarms stop until Nightstand is
back.

Nightstand restarts itself if it crashes or stops answering. On some Pod 5
hubs it also restarts the Pod if its system freezes, or if the stock Wi-Fi
driver has crashed and the network stays down. Other models get no Pod
restarts. On any Pod with that Wi-Fi driver, Nightstand first tries one
Wi-Fi reconnect after 3 minutes offline. The watchdog was checked on one
Pod 5 hub, and the reconnect after a deliberate disconnect, not a real
outage. Whether a restart brings Wi-Fi back isn't confirmed yet
([which hubs, how and how often](ops/ANTIBRICK.md#health-check-and-watchdogs)).

### What happens if an install fails?

Updates and switches from another free-sleep fork keep backups and try to
restore the previous version when startup fails, including after a power
loss ([details and limits](ops/ANTIBRICK.md#what-is-backed-up-and-checked)).
If the app still loads, you can go back a version in Settings > Software.
If it doesn't, recovery needs SSH
([step 18](INSTALLATION.md#18-add-an-ssh-config)) or the serial cable, and
so does a failed first install. On a Pod 3 or Pod 4 a
[firmware reset](INSTALLATION.md#going-back-to-the-eight-sleep-app) is the
last resort.

Automated tests simulate interrupted updates, slow restarts, full disks and
bad downloads. On my Pod 5, a bad checksum was refused, and update,
downgrade, rollback, reset-and-restore and one power cut during an update
passed. A power cut at the moment the files are swapped is covered only by
automated tests. [The testing guide](docs/TESTING.md#hardware-checks) lists
each check and its gap.

### Where can I get help?

Report problems here, not to free-sleep, which isn't responsible for this
fork. [Open an issue](https://github.com/LTimothy/nightstand/issues) with
your Pod model, Nightstand version and what happened. Include
[`fs-debug`](INSTALLATION.md#nightstand-shortcuts) output if you can, minus
personal and network details.

## What has been tested

| Pod | What to expect |
| --- | --- |
| Pod 5 | I have used it nightly since July 2026. |
| Pod 3, Pod 4 | Supported by free-sleep, not tested with Nightstand. |
| Pod 1, Pod 2 | Not supported. |
| Pod 6 | Unknown. |

One Pod 3 owner's reports led to three fixes; only the first is confirmed
on that Pod. The adjustable base controls are untested, because I have no
base. Biometrics has been tested only on one Pod 5 and checked against one
public dataset.

I write much of the code with AI coding tools; each change passes the tests
below and a separate review before it lands, and I decide what ships.
Releases start on the beta channel and run on my own Pod 5 before I mark
them stable.

Thousands of automated tests run in
[CI](https://github.com/LTimothy/nightstand/actions/workflows/ci.yaml) on
every push; [docs/TESTING.md](docs/TESTING.md) lists them and the known
gaps.

## Installing

Follow **[INSTALLATION.md](INSTALLATION.md)**. You need a Mac or Linux
computer, some comfort with a terminal and, except on a Pod 3 with an SD
card, a serial cable (about $70 in parts). On another free-sleep fork
already? [Coming from free-sleep](docs/COMING_FROM_FREE_SLEEP.md) covers
switching without reinstalling, and going back.

Once installed, the app is at `http://eight-pod.local:3000` (or
`http://<POD_IP>:3000`). Keep the Pod on a trusted network and do not expose it to
the internet. For access away from home, see
[remote access with Tailscale](docs/REMOTE_ACCESS.md).

For Home Assistant, install
[hass-nightstand](https://github.com/LTimothy/hass-nightstand).
[Integrations](docs/INTEGRATIONS.md) covers Homebridge, scripts and the API.
Homebridge users should read it first: the plugin's keepAlive default
replaces the Pod's scheduled off timer with a 12-hour one.

## Features

- Temperature by hand or on a schedule, in °F, °C or the Eight Sleep app's
  -10 to +10 scale
- Schedules for power, temperature, priming and vibration alarms, with a
  one-side pause, and Rhythms (beta): named plans per side and a week that
  assigns one to each day
- For rhythms: Smart Schedule (a temperature curve through the night),
  turn-off when you get up, and suggestions based on your manual changes,
  which Adjust automatically can add on its own
- Away mode and LED brightness
- Adjustable base control (untested)
- Optional sleep data kept on the Pod (see [Biometrics](#biometrics)): time
  in bed, plus heart rate and (with New sleep tracking) breathing rate
  estimates
- Presence auto-off after 45 minutes with nobody in bed (on by default;
  needs Biometrics)
- Diagnostics, cover button settings, swapping sides and three themes
- Updates from the app with stable and beta channels and a rollback to the
  previous version (see [Updating](#updating))
- A Home Assistant integration and an HTTP API (see [Installing](#installing))

[docs/FEATURES.md](docs/FEATURES.md) has the switches, defaults and limits
of the features that need more than a line.

## Biometrics

Biometrics is off by default. Install it once on the Pod with the command
below, then turn it on in Settings > Features.

```bash
sh /usr/local/lib/nightstand/live/scripts/enable_biometrics.sh
```

Sleep data stays on the Pod ([server/API.md](server/API.md)). Low-disk
protection, on by default, deletes old detail to free space, and deleted
detail can't be restored ([details](docs/FEATURES.md#storage)).

### Accuracy

Heart rate and breathing estimates have been checked only on a public
dataset, never on a Pod, and in a shared bed one side can pick up the
partner's heartbeat. HRV, sleep stages and the sleep score aren't shown.
New sleep tracking (beta) was checked on one Pod 5 over seven nights.
[docs/VALIDATION.md](docs/VALIDATION.md) has the method, figures and limits,
including upstream free-sleep's own comparison.

<p align="center">
  <img src="docs/presence-before-after.png" width="720" alt="Before and after: vibration and capacitance readings for each side, and when each side read as occupied under the old and new tracking">
</p>

One of those nights, old tracking against new. The labels come from New
sleep tracking, not from the notes.

## Updating

Use Settings > Software or `fs-update` on the Pod.

The updater checks each download against its published checksum, when one
exists. That catches a corrupted or swapped download, but not a compromised
GitHub account. An update from 3.5.1 or earlier is not checked and needs
more than 1,500 MB free on `/` and 2,000 MB on `/persistent`; a Pod with
less can't take it ([details](INSTALLATION.md#nightstand-shortcuts)).

Schedules and alarms pause for up to 5 minutes while Nightstand restarts,
so the app asks first if a side is on or an alarm is near
([details](INSTALLATION.md#nightstand-shortcuts)). The updater's checks
after a restart are basic, so try your usual controls afterwards.

Rolling back restores the previous code and its firewall rules (which may
be looser), not an earlier database. Installing another release replaces the
rollback copy.

To start over, run `fs-reset` on the Pod. It erases Nightstand's settings,
schedules and sleep data but keeps its backups and the firmware's own raw
recordings ([where, to delete them too](INSTALLATION.md#nightstand-shortcuts)).

## What Nightstand sends to the internet

- Nightstand has no error reporting or analytics. The app fetches only the
  release list and changelog from GitHub
  ([a browser test](app/e2e/privacy.spec.ts) on the demo build checks this).
- Installs and updates download from GitHub and npm, Node through Volta and,
  for Biometrics, Python packages from PyPI. The installer also reads the
  time from google.com.
- With the firewall rules on, only time sync, name lookups and update
  downloads get out
  ([step 19](INSTALLATION.md#19-add-firewall-rules-to-limit-internet-access)).
  With Tailscale running, HTTPS, name lookups and UDP to any server are
  allowed, Eight Sleep's included.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Pull requests go to the `dev` branch.

## Credits

Nightstand is a fork of [jmew/free-sleep](https://github.com/jmew/free-sleep),
which builds on the original
[throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep)
(upstream free-sleep in these docs). Most of the code here is theirs:
upstream built the installer, server, app and biometrics pipeline, and
jmew's fork reworked presence detection and added sleep stages, one-time
alarms, adjustable base control and live screen updates.
Matt Gates ([@Geczy](https://github.com/Geczy/free-sleep)) originally wrote
the adjustable base control that jmew's fork carried
([driver](https://github.com/Geczy/free-sleep/commit/74d6439c0fffbd634e3b84ec054cb52d741eddab),
[angle maps](https://github.com/Geczy/free-sleep/commit/fccb7916fbf3f8f1e0da4324de57bdf1a1fe12a4)).
His
[preset integration](https://github.com/Geczy/free-sleep/commit/c17cb0866489889b2230f698e99eb74184c15623)
also includes the HTTP route, app API client and four-tap base action.
Multiple alarms per night came from
[SFenton's fork](https://github.com/SFenton/free-sleep), and `sensorTemps`
came from Felix Sommer's [Beat2er fork](https://github.com/Beat2er/free-sleep).
[@bobobo1618](https://github.com/bobobo1618) worked out how the Pod is
controlled through `dac.sock`. Other contributions are credited in the
[changelog](CHANGELOG.md).

## Related projects

- [sleepypod](https://github.com/sleepypod/core): local control with a web and [iOS](https://github.com/sleepypod/ios) app.
- [Lunaris](https://github.com/Schluggi/lunaris): Pod firmware built around Home Assistant and MQTT.
- [hass-free-sleep](https://github.com/Mrtenz/hass-free-sleep): a Home Assistant integration for free-sleep.

## License

[MIT](LICENSE.md), the same terms as upstream free-sleep. The first copyright
line there is upstream's notice, kept as they published it. There is no
warranty; see the [disclaimer](DISCLAIMER.md). In the app, Settings > About
and license lists the third-party licenses.
