# Features

The [README](../README.md#features) has the short list. Sleep tracking has
[its own guide](../biometrics/BIOMETRICS.md).

- **Every night:** [Alarms](#alarms) · [Rhythms](#rhythms) ·
  [Smart Schedule](#smart-schedule) ·
  [Suggestions](#suggestions-from-your-changes) ·
  [Presence auto-off](#presence-auto-off)
- **The bed:** [Cover buttons](#cover-buttons) · [Swap sides](#swap-sides) ·
  [Themes](#themes) · [Daily priming restart](#daily-priming-restart)
- **Upkeep:** [Storage](#storage) ·
  [Raw data in memory](#keep-raw-sensor-data-in-memory) ·
  [Diagnostics](#diagnostics-cards)

## Alarms

Alarms are vibration only and ring only while Nightstand is running. Keep
another alarm until you trust your setup.

- **The side must be on**, unless Ring alarms when the side is off (Settings >
  Features, off by default) is on. A snoozed alarm rings either way.
- **An alarm is missed** if Nightstand is stopped, restarting or updating at
  its time, or the Pod doesn't answer within 3 minutes. The app says why.
- **After a restart**, a weekly schedule alarm still rings if Nightstand is
  back within 3 minutes of its time. One-time, per-night override and Rhythms
  alarms are shown as missed.
- **Away mode and a paused schedule** skip alarms without a notice, except that
  a pause doesn't affect one-time alarms.

## Rhythms

A rhythm is a named plan for one side. Each weekday has one, and you can
change single dates.

Rhythms is in beta. Its switch is in Settings > Features: on for a new
install, while an update keeps the weekly schedule until you turn it on.

## Smart Schedule

Sets a rhythm's temperatures for you: comfortable when you lie down, a little
cooler once you settle, and gently warmer before your wake time. Choose it in
the rhythm's editor on the Schedule page; new rhythms start with it.

- **The curve's shape** doesn't change from night to night. Its base
  temperature changes only when you change it or a
  [suggestion](#suggestions-from-your-changes) is added.
- **The cool-down** starts at bedtime. With Biometrics on, it starts once you
  have been in bed for 20 minutes, but not before bedtime. If presence isn't
  reporting, it starts at bedtime, or when reporting stops if that is later.
  Either way it starts no more than two hours after bedtime. It reads only
  whether you are in bed.

**When I get up** turns a side off about 10 minutes after you get up, and no
later than 3 hours past the scheduled off time. It is set per rhythm and needs
Biometrics. A rhythm set by hand keeps its last scheduled temperature until
then.

- If Nightstand stops, the side goes off about 15 minutes after its scheduled
  off time, or within about 15 minutes of Nightstand stopping if that is
  later.
- While its schedule is paused, the side goes off at the latest off time.

Both rely on presence, which in a shared bed can mistake the other sleeper
for you. The timings are my own estimates
([what was checked](VALIDATION.md#smart-schedule)), and the studies under
"The research behind it" in the app didn't test this curve. It is not
medical advice.

## Suggestions from your changes

If you keep making the same temperature change during a rhythm, Nightstand
suggests adding it. The switch is in Settings > Features, on by default.
Nothing changes until you add a suggestion, unless Adjust automatically is on
for that side.

- **When one appears:** after 5 nights, for a change made the same way on half
  or more of a rhythm's last 14 nights. It shows on the Schedule page with the
  nights behind it.
- **What counts:** changes from the app, the cover and other apps on your
  network.
- **What is noted:** when, what the bed was at, what was set, what the rhythm
  planned, and what the schedule set during each rhythm night.
- **On each rhythm's card:** its schedule and, where a typical night of the
  last 14 differs from it, what the bed was set to instead.
- **How long notes are kept:** 90 days, on the Pod. Delete notes in Settings
  removes them. Backups leave out the notes and the Smart Schedule history,
  and a reset deletes both.

### Adjust automatically

Adds small suggestions for you. Each side has a switch under Suggestions on
the Schedule page, off by default. It needs Biometrics and New sleep tracking.

- **How much:** one base step on a Smart Schedule rhythm, or one set point
  that moves 3°F or less on a rhythm set by hand. Never above 96°F, and at
  most one change per side in 7 days.
- **When:** only while the side is off, for the next time that rhythm runs.
  Nights the side read empty are not counted.
- **Undo:** each change is listed under Changes for 90 days, and you can undo
  it while it is listed. Undo puts back only what was added, and is refused if
  the rhythm has changed since.

I haven't checked whether it changes anyone's sleep. The
[full rule and its limits](VALIDATION.md#suggestions-from-your-changes) cover
shared beds and automations.

## Presence auto-off

Turns a side off after 45 minutes with nobody on it, outside its scheduled on
hours. Skipped in away mode, while its schedule is paused, or when presence
isn't reporting. The switch, in Settings > Features, is on by default but
needs Biometrics, which is off by default.

## Cover buttons

Sets what the buttons on a Pod 5 cover do. The card, under Settings > Bed and
sides, appears only with a Pod 5 cover on a Pod 4 or Pod 5 hub. It does not
need Biometrics.

**On a Pod 4 hub**, whose firmware ignores short clicks:

- Turn on Read cover buttons (off by default).
- Plus and minus clicks step that side by 1 °F by default. The center (logo)
  button stops an alarm or sets a favorite temperature. Both take effect 15 to
  25 s later.
- Under the switch, set the step, a plus and minus swap and the center button
  temperature for each side.

**On a Pod 5 hub**, there is nothing to turn on:

- A Pod 5 cover has no tap zones, so the card sets what plus, minus and the
  center button do for each side, and replaces Tap gestures.
- Center button presses take effect up to 30 s late.
- A center button double press can set another temperature for 1 to 10
  minutes, then return to the earlier one. It is off by default, and changing
  the temperature ends it.
- A switch, off by default, adds a 3 s vibration when a center button press
  is applied.

## Swap sides

Moves each person's settings, schedules and rhythms to the other side. It is
under Settings > Bed and sides.

Earlier nights on the Sleep page and phones follow their person; a tab opened
at `/left` or `/right` stays on that physical side.

## Themes

Three themes under Settings > Bed and sides > Theme, saved on each device:
lamp (the default), free-sleep classic and jmew. The last two follow the
original free-sleep app by throwaway31265 and jmew's fork of it.

## Daily priming restart

With daily priming on, the Pod also restarts an hour before each prime, as
free-sleep does. To stop that, turn off Restart the Pod an hour before priming
under Settings > Bed and sides > Priming.

System status reports a daily prime that was not confirmed, and warns when
clock synchronization is unavailable or the clock is unsynchronized.

## Storage

These switches are under Settings > Features > Storage.

| Switch | Default | What it does |
| --- | --- | --- |
| Low-disk protection | On | Deletes the oldest detail when less than 150 MiB is free. |
| Delete detail after 30 days | Off | Deletes detailed vitals older than 30 days. |
| Keep the system log in memory | Off | Cuts flash writes from the next Pod restart. The log then clears on every restart. |
| Write flash less often | Off | Cuts flash writes. A power cut can lose up to the last minute of recordings. |
| Keep raw sensor data in memory | Off | Cuts flash writes. Read [the section below](#keep-raw-sensor-data-in-memory) first. |

> [!CAUTION]
> Deleted detail cannot be restored. Both deleting switches keep at least the
> last two nights of detail, and every nightly summary, sleep record and
> score.

[Metrics retention](METRICS_RETENTION.md) has the exact rules. The
installation guide says
[how to undo](../INSTALLATION.md#what-installation-changes-on-the-pod) the
switches that cut flash writes.

### Keep raw sensor data in memory

Starts Eight Sleep's firmware in a memory folder. Tested on Pod 5 only.

It keeps about the last 30 minutes of raw recordings in memory and stops
copying new ones to the raw archive on flash. Sleep analysis and the daily
calibration then read the saved sensor summaries.

> [!WARNING]
> Before you turn it on:
>
> - Results from summaries have not yet been compared with results from RAW
>   files over real nights.
> - A power cut or restart loses what is in memory, and heart rate, HRV and
>   breathing cannot be recomputed for those nights.
> - Switching it on or off restarts the firmware, so heating and cooling stop
>   briefly. Both sides must be off.

It is offered only when the firmware start script has the expected shape and
sensor summaries are being saved. On firmware that streams sensor data over
NATS the switch shows "Not available on this firmware yet."

It turns itself off, and says why on the same screen. It acts right away in
these cases, even with a side on, so heating and cooling can stop briefly
during the night:

- the firmware restarts repeatedly or starts without the memory folder
- the firmware saves a new file in memory, or the folder fills halfway
- sensor summaries stop being saved while Biometrics is on

It waits until both sides are off if the firmware keeps more and more files
open, the Pod stays low on memory, or its systemd drop-in is removed by hand.

## Diagnostics cards

Extra readings on System status. They send no hardware commands and need
Biometrics.

| Card | What it shows | Switch | Default |
| --- | --- | --- | --- |
| Firmware health | Selected firmware health messages | Settings > Pod and diagnostics > Diagnostics | On |
| Firmware target | The firmware's thermostat targets | Same | Off |
| Tap diagnostics | Button and tap candidates | Same | Off |
| Cooling warning | Water warming during cooling demand | Settings > Features | Off |
| Sensor source | Whether sleep tracking reads the Pod's RAW files or a NATS stream | None | Shown with Biometrics on |

- **Firmware target and Cooling warning** need a Pod 4 or newer that reports
  those readings.
- **Sensor source** also shows a NATS stream's name, storage type, size and
  the age of its oldest message, or the RAW folder and how often a new file
  starts.
