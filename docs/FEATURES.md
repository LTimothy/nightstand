# Features

Switches, defaults and limits for the features in the
[README list](../README.md#features) that need more than a line.

## Rhythms

Rhythms is in beta. It is on for a new install; an update keeps the weekly
schedule until you turn it on. A rhythm is a named plan per side, a week
assigns one to each day, and single dates can be changed on their own.

## Alarms

Alarms are vibration only and ring only while Nightstand is running. An
alarm rings only on a side that is on, unless Ring alarms when the side is
off (Settings > Features, off by default) is on. A snoozed alarm rings even
if the side was turned off.

If Nightstand is stopped, restarting or updating at the alarm's time, or the
Pod doesn't answer within 3 minutes, the alarm is missed, and the app shows
which one and why. After a restart, a weekly schedule alarm still rings if
Nightstand is back within 3 minutes of its time; one-time, per-night
override and Rhythms alarms are shown as missed. Away mode and a paused
schedule skip alarms without a notice, so keep another alarm until you trust
your setup.

## Storage

Two switches under Settings > Features > Storage delete old data:

- Low-disk protection (on by default) deletes the oldest detail when less
  than 150 MiB is free.
- Delete detail after 30 days (off by default) deletes detailed vitals older
  than 30 days.

Both keep at least the last two nights of detail, and every nightly summary,
sleep record and score. Deleted detail cannot be restored.
[Metrics retention](METRICS_RETENTION.md) has the exact rules, and how long
temperature history and sensor summaries are kept.

Two more, both off by default, cut writes to flash: Keep the system log in
memory and Write flash less often. A power cut can then lose the log, or up to
the last minute of recordings
([how to undo them](../INSTALLATION.md#what-installation-changes-on-the-pod)).

### Keep raw sensor data in memory

Off by default, and tested on Pod 5 only. It starts Eight Sleep's firmware in a
memory folder, keeps about the last 30 minutes of raw recordings there and
stops copying new ones to the raw archive on flash, which cuts flash writes.
Sleep analysis and the daily calibration then read the saved sensor summaries.

Before you turn it on:

- Results from summaries have not yet been compared with results from RAW files
  over real nights.
- A power cut or restart loses what is in memory, and heart rate, HRV and
  breathing cannot be recomputed for those nights.
- Switching it on or off restarts the firmware, so heating and cooling stop
  briefly. Both sides must be off.

It is offered only when the firmware start script has the expected shape and
sensor summaries are being saved. On firmware that streams sensor data over
NATS the switch shows "Not available on this firmware yet."

It turns itself off, and says why on the same screen, if:

- the firmware restarts repeatedly or starts without the memory folder
- the firmware saves a new file in memory, or the folder fills halfway
- sensor summaries stop being saved while Biometrics is on
- the firmware keeps more and more files open, or the Pod stays low on memory
- its systemd drop-in is removed by hand

For the first three it acts right away, even with a side on, so heating and
cooling can stop briefly during the night. For the last two it waits until
both sides are off.

## Diagnostics cards

Firmware target, Firmware health and Tap diagnostics show the firmware's
thermostat targets, selected health messages and button/tap candidates on
System status. Their switches are under Settings > Pod and diagnostics >
Diagnostics. Cooling warning, under Settings > Features, reports water
warming during cooling demand. All four need Biometrics and send no hardware
commands. Firmware health is on by default, the others off. Firmware target
and Cooling warning need a Pod 4 or newer and stay hidden on a Pod that does
not report those readings.

Sensor source, also on System status, shows whether sleep tracking reads the
Pod's RAW files or a NATS stream. For a NATS stream it shows the stream's
name, its storage type, its size and the age of its oldest message; for RAW
files, the folder and how often a new file starts. It needs Biometrics and
only reads.

## Cover buttons

The Cover buttons card is under Settings > Bed and sides. It appears only with
a Pod 5 cover on a Pod 4 or Pod 5 hub, and does not need Biometrics.

A Pod 4 hub's firmware ignores short clicks on the cover's buttons. With Read
cover buttons on (off by default), each plus or minus click steps that side
by 1 °F by default, and the center (logo) button stops an alarm or sets a
favorite temperature, 15 to 25 s later. The step, a plus and minus swap and
the center button temperature are set per side under the switch.

A Pod 5 hub handles its buttons itself, so there is nothing to turn on. A
Pod 5 cover has no tap zones, so the card sets what plus, minus and the center
button do for each side and replaces Tap gestures. Nightstand reads center
button presses from the Pod's log, so they take effect up to 30 s late. A
center button double press can also set a side to another temperature for 1
to 10 minutes and then return it to the earlier one. It is off until you turn
it on, and changing the temperature ends it. A switch, off by default, adds a
3 s vibration when a center button press is applied.

## Swap sides

Swap sides under Settings > Bed and sides moves each person's settings,
schedules and rhythms to the other side; the Sleep page keeps showing each
person their own earlier nights. Phones follow their person; a tab opened at
`/left` or `/right` stays on that physical side.

## Themes

Three themes under Settings > Bed and sides > Theme, saved on each device:
lamp (the default), free-sleep classic and jmew. The last two follow the
original free-sleep app by throwaway31265 and jmew's fork of it.

## Presence auto-off

On by default but needs Biometrics, which is off by default. It turns a side
off after 45 minutes with nobody on it, outside its scheduled on hours.

## Daily priming restart

With daily priming on, the Pod also restarts an hour before each prime, as
free-sleep does. To stop that, turn off Restart the Pod an hour before priming
under Settings > Bed and sides > Priming.
System status reports when the daily prime was not confirmed and warns when
clock synchronization is unavailable or reports an unsynchronized clock.

## Smart Schedule

Smart Schedule sets a rhythm's temperatures: comfortable when you lie down,
a little cooler once you have settled, and warming gently before your wake
time. The shape of the curve doesn't change from night to night. Its base
temperature changes only when you change it, when you add a suggestion, or
when Adjust automatically adds one; see
[Suggestions](#suggestions-from-your-changes).
With Biometrics on, its only input is whether you are in bed: the cool-down
starts once you have been in bed for 20 minutes, but not before bedtime. If
presence isn't reporting, it starts at bedtime, or when reporting stops if
that is later. Either way it starts no more than two hours after bedtime.

A rhythm can also turn a side off "When I get up": about 10 minutes after
you get up, and no later than 3 hours past the scheduled off time. It works
in either mode, and a rhythm set by hand keeps its last scheduled
temperature until then. If Nightstand stops, such a side goes off about 15
minutes after its scheduled off time, or within about 15 minutes of
Nightstand stopping if it is already being kept on past it. While its
schedule is paused, it goes off at the latest off time.

Both rely on presence, which in a shared bed can mistake the other sleeper
for you. The timings are my own estimates
([what was checked](VALIDATION.md#smart-schedule)), and the studies under
"The research behind it" in the app didn't test this curve. It is not
medical advice.

## Suggestions from your changes

On by default, under Settings > Features next to Rhythms. While it is on,
Nightstand notes each temperature change made by hand during a rhythm:
when, what the bed was at, what was set and what the rhythm planned. Changes
from the cover and from other apps on your network count too. After 5
nights, a change made the same way on half or more of a rhythm's last 14
nights shows on the Schedule page with the nights behind it, and one action
adds it to the rhythm. Nothing changes until you add it, unless Adjust
automatically is on for that side.

Adjust automatically is a switch for each side, under Suggestions on the
Schedule page. It is off by default and needs Biometrics and New sleep
tracking. While it is on, a small suggestion is added for you: one base step
on a Smart Schedule rhythm, or one set point that moves 3°F or less on a
rhythm set by hand, never above 96°F, and at most one change per side in 7
days. Nights the side read empty are not counted for it. It adds only while
the side is off, and the change applies the next time that rhythm runs. Each
change is listed under Changes for 90 days with the nights behind it, and you
can review or undo any of them while they are listed. Undo puts back only what
was added, and is refused if the rhythm has changed since. It aims for fewer
hand changes; I haven't checked whether it changes anyone's sleep.

Each rhythm's card on the Schedule page draws its schedule and, where a
typical night of the last 14 differs from it, what the bed was set to
instead, with one sentence saying what half or more of the nights did. For
that, Nightstand also notes what the schedule set during each rhythm night.

The notes stay on the Pod for 90 days. Delete notes in Settings removes
them. Neither the notes nor the Smart Schedule history is part of a backup,
and a reset deletes both. The
[full rule and its limits](VALIDATION.md#suggestions-from-your-changes),
including shared beds and automations, are with the other checks.
