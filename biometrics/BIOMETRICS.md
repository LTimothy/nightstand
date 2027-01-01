# Biometrics

These are estimates from bed sensors, not medical measurements. Don't use
them for health decisions.

With Biometrics on, Nightstand estimates when each side is in bed, heart
rate, breathing rate and sleep from the Pod's sensors. I test it on my own
Pod 5 only.

The pipeline, including the vitals code built on HeartPy, comes from upstream
[throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep);
sleep stages, the sleep score and a rework of presence detection come from
[jmew/free-sleep](https://github.com/jmew/free-sleep); Nightstand has changed
parts of all of it. Smaller credits are in [DEVELOPER.md](DEVELOPER.md),
which describes the code.

## Turning it on

It is off by default. Install it once on the Pod as root, then turn it on in
Settings > Features:

```bash
sh /usr/local/lib/nightstand/live/scripts/enable_biometrics.sh
```

The switch won't change while an update, rollback or fork switch is running;
wait for it to finish. Low-disk protection, on by default, deletes old detail
to free space, and deleted detail can't be restored
([details](../docs/FEATURES.md#storage)).

## What the numbers are

Time in bed is measured from detected presence, so wrong presence gives a
wrong entry, exit or side. Heart rate and, with New sleep tracking on,
breathing rate are estimates. HRV, sleep stages, time asleep and the sleep
score aren't validated and aren't shown; the sleep score is still in the
API.

Heart rate and breathing were checked only on a public dataset (Li et al.,
2024) recorded with an under-mattress sensor, not a Pod, with 22 healthy
young adults sleeping alone. Nobody has worn a reference device on my Pod,
so there is no accuracy figure for a Pod. In a shared bed, movement on one
side reaches the other side's sensor through the mattress: old tracking can
read an empty side as occupied, and that side's heart rate and breathing can
then carry the partner's values.
[docs/VALIDATION.md](../docs/VALIDATION.md) has the figures, the method, the
reasons each number is or isn't shown, and upstream free-sleep's own
heart-rate comparison.

## Privacy

Nightstand keeps sleep data on the Pod and sends it nowhere. The app has no
login, so any device that can reach the Pod can read all of it. With
Biometrics on, the Pod also keeps sensor summaries and temperature history
([how long](../docs/METRICS_RETENTION.md)). Raw sensor recordings are archived
for 14 days by default, or less when free space runs low. Archiving runs
whether Biometrics is on or off; its setting (Settings > Features, "Keep raw
sensor recordings") shows only while Biometrics is on. With Keep raw sensor
data in memory on, new recordings are not archived. Nightly analysis needs
those recordings, so a shorter archive limits how far back it can be rerun; it
doesn't delete stored sleep records or vitals. Eight Sleep's firmware can
upload raw recordings unless the [firewall
rules](../INSTALLATION.md#19-add-firewall-rules-to-limit-internet-access) are
on.

## Other limits

The vibration sensors respond to changes in pressure, not to steady weight,
so a very still sleeper can drop below the level that counts as present,
which leaves gaps in vitals. Heart rates outside a fixed range leave gaps too
(40 to 90 bpm with old tracking; see
[docs/CALIBRATION.md](../docs/CALIBRATION.md)). Pod 3 has two vibration
sensors per side, Pod 4 and Pod 5 have one, and covers write capacitance
data in different formats. Only a Pod 5 has been tested. Newer firmware that
writes sensor data only to a local stream, not to files, is read too, live
and nightly, but I haven't run Nightstand on a Pod with that firmware yet.

## New sleep tracking (beta)

On a Pod 5 whose cover writes the newer capacitance records (the format the
firmware calls `capSense2`), this switch in Settings > Features takes
presence from the capacitance sensor under each side, which responds mainly
to the person on it. Heart rate and breathing then come from newer
estimates, which leave a minute blank when the signal is unclear. A side
stays on old tracking until capacitance presence is ready (before the first
calibration, for example), or when calibration is missing or the capacitance
readings go stale. So turning the switch on doesn't by itself mean New sleep
tracking is running.

Elsewhere, including a Pod 5 with the older `capSense` records, the switch
has not been checked against anyone's sleep. It changes the nightly records
and which minutes get heart rate and breathing. Schedules, the in-bed
indicator and presence auto-off stay on the vibration sensor unless you also
turn on Capacitance presence (beta), offered on hubs other than Pod 5
([what was checked](../docs/CALIBRATION.md#new-sleep-tracking)).

On one Pod 5 over seven nights, its bed entry and exit times were within 9
minutes of both sleepers' own notes on every night but one
([details](../docs/VALIDATION.md#presence-with-new-sleep-tracking)). Other
models and the older `capSense` format haven't been checked.

## Calibration

[DEVELOPER.md](DEVELOPER.md#what-runs-and-when) lists when live presence,
nightly analysis and calibration run, and what each writes. A calibration
started by hand (Settings > Pod and diagnostics > System status)
doesn't check whether the bed is occupied, so only run it when the bed is
empty.
