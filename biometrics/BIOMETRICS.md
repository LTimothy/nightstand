# Biometrics

Optional sleep tracking: with Biometrics on, Nightstand estimates when each
side is in bed, heart rate, breathing rate and sleep. These are not medical
measurements. Don't use them for health decisions.

I test it on my own Pod 5 only.

[Turning it on](#turning-it-on) ·
[What the numbers are](#what-the-numbers-are) ·
[Privacy](#privacy) ·
[New sleep tracking](#new-sleep-tracking-beta) ·
[Other limits](#other-limits) ·
[Calibration](#calibration) ·
[Credits](#credits)

## Turning it on

It is off by default. Install it once on the Pod as root, then turn on
Biometrics in Settings > Features:

```bash
sh /usr/local/lib/nightstand/live/scripts/enable_biometrics.sh
```

The switch won't change while an update, rollback or fork switch is running.
Low-disk protection, on by default, deletes old detail to free space, and it
can't be restored ([details](../docs/FEATURES.md#storage)).

## What the numbers are

| Number | In the app | What to know |
| --- | --- | --- |
| Time in bed | Shown | Measured from detected presence, so wrong presence gives a wrong entry, exit or side |
| Heart rate | Shown | An estimate |
| Breathing rate | Shown with New sleep tracking on | An estimate |
| HRV, sleep stages, time asleep | Not shown | Not validated |
| Sleep score | Not shown, still in the API | Not validated |

- **There is no accuracy figure for a Pod.** Nobody has worn a reference
  device on my Pod. Heart rate and breathing were checked only on a public
  dataset (Li et al., 2024) recorded with an under-mattress sensor, not a Pod,
  with 22 healthy young adults sleeping alone.
- **In a shared bed, the sides can mix.** Old tracking can read an empty side
  as occupied, and its heart rate and breathing can then carry the partner's
  values.

[How the sleep numbers were checked](../docs/VALIDATION.md) has the figures,
the method and the reasons.

## Privacy

Nightstand keeps sleep data on the Pod and sends it nowhere.

- **No login.** Any device that can reach the Pod can read all of it.
- **Eight Sleep's firmware** can upload raw recordings unless the
  [firewall rules](../INSTALLATION.md#19-add-firewall-rules-to-limit-internet-access)
  are on.
- **Raw sensor recordings** are archived for 14 days by default, or less when
  free space runs low, whether Biometrics is on or off. The setting
  (Settings > Features, "Keep raw sensor recordings") shows only while
  Biometrics is on. With Keep raw sensor data in memory on, new recordings are
  not archived.
- **A shorter archive** limits how far back nightly analysis can be rerun. It
  doesn't delete stored sleep records or vitals.
- **Sensor summaries and temperature history** are also kept while Biometrics
  is on ([how long](../docs/METRICS_RETENTION.md)).

## New sleep tracking (beta)

Takes presence from the capacitance sensor under each side, which responds
mainly to the person on it, instead of the vibration sensor. It also uses
newer heart rate and breathing estimates, which leave a minute blank when the
signal is unclear. The switch is in Settings > Features and is off by default.

What it changes depends on the Pod:

- **On a Pod 5 whose cover writes the newer capacitance records** (the format
  the firmware calls `capSense2`), it does all of the above.
- **On any other Pod, including a Pod 5 with the older `capSense` records,** it
  changes the nightly records and which minutes get heart rate and breathing.
  This has not been checked against anyone's sleep. Schedules, the in-bed
  indicator and presence auto-off stay on the vibration sensor unless you also
  turn on Capacitance presence (beta), offered on hubs other than Pod 5
  ([what was checked](../docs/CALIBRATION.md#new-sleep-tracking)).

With the switch on, a side still uses old tracking until capacitance presence
is ready (before the first calibration, for example), or when calibration is
missing or the capacitance readings go stale.

Its bed entry and exit times were
[checked on one Pod 5](../docs/VALIDATION.md#presence-with-new-sleep-tracking).

## Other limits

- **Still sleepers:** a very still sleeper can drop below the vibration level
  that counts as present, which leaves gaps in vitals.
- **Fast or slow heart rates:** rates outside a fixed range leave gaps too (40
  to 90 bpm with old tracking; see
  [the filters](../docs/CALIBRATION.md#vitals-filters)).
- **Other Pods:** only a Pod 5 has been tested. Pod 3 has two vibration
  sensors per side, Pod 4 and Pod 5 have one, and covers write capacitance
  data in different formats.
- **Newer firmware** that writes sensor data only to a local stream is read
  too, but I haven't run Nightstand on a Pod with that firmware yet.

## Calibration

Calibration measures an empty-bed baseline for each side in the evening
([times and details](../docs/CALIBRATION.md#what-calibration-does)).

**Only start one by hand when the bed is empty** (Settings > Pod and
diagnostics > System status). That run doesn't check whether the bed is
occupied.

[DEVELOPER.md](DEVELOPER.md#what-runs-and-when) lists when each part runs and
what it writes.

## Credits

The pipeline, including the vitals code built on HeartPy, comes from upstream
[throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep);
sleep stages, the sleep score and a rework of presence detection come from
[jmew/free-sleep](https://github.com/jmew/free-sleep); Nightstand has changed
parts of all of it. Smaller credits are in [DEVELOPER.md](DEVELOPER.md),
which describes the code.
