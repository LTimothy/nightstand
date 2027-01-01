<p align="center">
  <img src="docs/free-sleep-icon-rounded.svg" width="88" alt="Nightstand">
</p>

<h1 align="center">Nightstand</h1>

<p align="center"><b>Local control for Eight Sleep Pods, without the Eight Sleep app or membership.</b></p>

<p align="center">
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <a href="https://github.com/LTimothy/nightstand/releases/latest"><img src="https://img.shields.io/github/v/release/LTimothy/nightstand?label=stable" alt="Newest stable release"></a>
  <a href="https://github.com/LTimothy/nightstand/releases"><img src="https://img.shields.io/github/v/release/LTimothy/nightstand?include_prereleases&label=newest" alt="Newest release, including betas"></a>
  <a href="https://github.com/LTimothy/nightstand/actions/workflows/ci.yaml"><img src="https://github.com/LTimothy/nightstand/actions/workflows/ci.yaml/badge.svg?branch=main" alt="CI"></a>
</p>

<p align="center">
  <img src="docs/hero.png" width="800" alt="The Bed, Schedule and Sleep screens of the Nightstand app, with sample data">
</p>

Nightstand runs on the Pod itself. You control temperature, schedules and
alarms from a browser on your home network, and sleep tracking is optional.
Installing it means opening the Pod, and on a Pod 5 there is no tested way
back to Eight Sleep's software. It's a personal fork of
[free-sleep](#credits).

**[Try the demo](https://ltimothy.github.io/nightstand/)** ·
**[Install](INSTALLATION.md)** ·
**[All features](docs/FEATURES.md)** ·
**[Home Assistant](https://github.com/LTimothy/hass-nightstand)**

## Features

- **Temperature** by hand or on a schedule, for each side
- **Vibration alarms**, weekly or one-time
- **Rhythms** (beta): a named plan for each kind of day, with a temperature
  curve through the night
- **Sleep tracking** (optional): time in bed, heart rate and breathing
  estimates, kept on the Pod
- **Cover buttons**, tap gestures and away mode
- **Updates in the app**, with a one-step way back to the previous version
- **Home Assistant** integration and an [HTTP API](docs/INTEGRATIONS.md)

## Will it work on my Pod?

| Pod | Status |
| --- | --- |
| Pod 5 | I use it every night, and other owners report running it. |
| Pod 4 | Owners report running it. I don't have one to test on. |
| Pod 3 | Owners report running it, and one has sent fixes. I don't have one to test on. |
| Pod 1, Pod 2 | Not supported. |
| Pod 6 | Unknown. |

Pods on newer firmware can have a locked bootloader, which blocks
installation. It has been reported on Pod 5
([issue #6](https://github.com/LTimothy/nightstand/issues/6)) and Pod 4
([free-sleep issue #66](https://github.com/throwaway31265/free-sleep/issues/66)),
and a firmware update could bring it to any model. You only find out at the
serial console, after opening the Pod. If your Pod 5 is new, read
[step 1](INSTALLATION.md#1-access-the-circuit-board) before you set it up in
the Eight Sleep app.
[What has been checked and reported](docs/TESTING.md#hardware-checks) lists
the evidence for each model.

## Before you install

> [!CAUTION]
> On a Pod 5 there is no tested way back to Eight Sleep's software. Please
> don't reset one after installing.

- **You have to open the Pod.** You also need a serial cable (about $70 in
  parts), except on a Pod 3 with an SD card. This may affect your warranty.
- **The Eight Sleep app stops working** with this Pod, along with its
  membership features and firmware updates.
- **There is no login.** Anyone on your network can control the Pod and see
  its sleep data, so never expose it to the internet.
- **Keep a backup alarm** until you trust your setup. Alarms ring only while
  Nightstand is running.

[What to know first](INSTALLATION.md#what-to-know-first) covers each of these
in full, and what happens if something fails.

## Install and update

Follow the **[installation guide](INSTALLATION.md)**. You need a Mac or Linux
computer and some comfort with a terminal. If your Pod already runs a
free-sleep fork, [switch without reinstalling](docs/COMING_FROM_FREE_SLEEP.md).

Then open `http://eight-pod.local:3000`, or the Pod's IP address on port 3000
if that name doesn't load. Update from Settings > Software.

More: [sleep tracking setup](biometrics/BIOMETRICS.md#turning-it-on) ·
[access away from home](docs/REMOTE_ACCESS.md) ·
[Homebridge and scripts](docs/INTEGRATIONS.md) ·
[recovery](ops/ANTIBRICK.md)

## Privacy

Nightstand has no analytics or error reporting, and sleep data stays on the
Pod. Eight Sleep's own firmware still runs underneath and can upload sensor
recordings unless the
[firewall rules](INSTALLATION.md#19-add-firewall-rules-to-limit-internet-access)
from install step 19 are on.
[What connects to the internet](INSTALLATION.md#what-nightstand-sends-to-the-internet)
has the full list.

## Help and contributing

[Open an issue](https://github.com/LTimothy/nightstand/issues) with your Pod
model, Nightstand version and what happened. Please report problems here, not
to free-sleep. Pull requests go to the `dev` branch; see
[CONTRIBUTING.md](CONTRIBUTING.md).

I write much of the code with AI coding tools. Each change passes automated
tests and a separate review, and releases start as betas on my own Pod 5
before I mark them stable.

## Credits

Nightstand is a fork of [jmew/free-sleep](https://github.com/jmew/free-sleep),
which builds on the original
[throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep)
(upstream free-sleep in these docs). Most of the code here is theirs:

- Upstream built the installer, server, app and biometrics pipeline.
- jmew's fork reworked presence detection and added sleep stages, one-time
  alarms, adjustable base control and live screen updates.
- Matt Gates ([@Geczy](https://github.com/Geczy/free-sleep)) originally wrote
  the adjustable base control that jmew's fork carried
  ([driver](https://github.com/Geczy/free-sleep/commit/74d6439c0fffbd634e3b84ec054cb52d741eddab),
  [angle maps](https://github.com/Geczy/free-sleep/commit/fccb7916fbf3f8f1e0da4324de57bdf1a1fe12a4)).
  His
  [preset integration](https://github.com/Geczy/free-sleep/commit/c17cb0866489889b2230f698e99eb74184c15623)
  also includes the HTTP route, app API client and four-tap base action.
- Multiple alarms per night came from
  [SFenton's fork](https://github.com/SFenton/free-sleep).
- `sensorTemps` came from Felix Sommer's
  [Beat2er fork](https://github.com/Beat2er/free-sleep).
- [@bobobo1618](https://github.com/bobobo1618) worked out how the Pod is
  controlled through `dac.sock`.

Other contributions are credited in the [changelog](CHANGELOG.md).

## Related projects

- [sleepypod](https://github.com/sleepypod/core): local control with a web and [iOS](https://github.com/sleepypod/ios) app.
- [Lunaris](https://github.com/Schluggi/lunaris): Pod firmware built around Home Assistant and MQTT.
- [hass-free-sleep](https://github.com/Mrtenz/hass-free-sleep): a Home Assistant integration for free-sleep.

## License

[MIT](LICENSE.md), the same terms as upstream free-sleep, with no warranty
([disclaimer](DISCLAIMER.md)). The first copyright line there is upstream's
notice, kept as they published it. Nightstand is not affiliated with, endorsed by,
or supported by Eight Sleep, Inc. "Eight Sleep" and "Pod" are used only to
identify compatible devices.
