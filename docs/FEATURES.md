# Features

The [README](../README.md#features) lists what Nightstand does. This page
has the switches, defaults and limits of the features that need more than a
line.

## Rhythms

Rhythms is in beta. It is on for a new install; an update keeps the weekly
schedule until it is turned on. A rhythm is a named plan per side, a week
assigns one to each day, and single dates can be changed on their own.

## Storage

Settings > Features > Storage has Low-disk protection (on by default), which
deletes old detailed vitals below 150 MiB free, then movement for nights
already summarized, and Delete detail after 30 days (off by default). Both
keep at least the last two nights of detail, nightly summaries, sleep
records and scores. Pruning makes
database pages reusable; it does not shrink the file, and deleted detail
cannot be restored ([metrics retention](METRICS_RETENTION.md)). Sleep
reads default to 90 days; the app can still browse older weeks.

## Diagnostics cards

Firmware target, Firmware health and Tap diagnostics show the firmware's
thermostat targets, selected health messages and button/tap candidates on
System status; their switches are under Settings > Pod and diagnostics >
Diagnostics. Cooling warning, under Settings > Features, reports water
warming during cooling demand. All four need Biometrics and do not send
hardware commands. Firmware health is on by default, the others off.
Firmware target and Cooling warning need a Pod 4 or newer and stay hidden on
a Pod that does not report those readings.

## Cover buttons

Cover buttons is for a Pod 4 hub with a Pod 5 cover, whose firmware ignores
short clicks on the cover's buttons. Each ignored plus or minus click steps
that side by 1 °F by default, and the center (logo) button stops an alarm or
sets a favorite temperature, 15 to 25 s later. It is off by default under
Settings > Bed and sides > Cover buttons and does not need Biometrics.

A Pod 5 hub handles its buttons itself, so there is no switch there; the
step, a plus and minus swap and a center button temperature are set per side
under the switch. On a Pod 5 hub with a Pod 5 cover, which has no tap zones,
the same card sets what plus, minus and the center button do, replaces Tap
gestures, and Nightstand reads center button clicks from the Pod's log.
There, a center button double press can also set a side to another
temperature for 1 to 10 minutes and then return it to the earlier
temperature; it is off until minutes are set, and changing the temperature
ends it. A switch, off by default, adds a 3 s vibration when a center button
press is applied.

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

Presence auto-off is on by default but needs Biometrics, which is off by
default. It turns a side off after 45 minutes with nobody on it, outside its
scheduled on hours.

## Daily priming restart

With daily priming on, the Pod also restarts an hour before each prime, as
free-sleep does (the switch is under Settings > Bed and sides > Priming).
System status reports when the daily prime was not confirmed and warns when
clock synchronization is unavailable or reports an unsynchronized clock.

## Smart Schedule

Smart Schedule sets a rhythm's temperatures: comfortable when you lie down,
a little cooler once you have settled in bed, and warming gently before your
wake time. The curve itself does not change from night to night; see
[Suggestions from your changes](#suggestions-from-your-changes) for
changes based on what you do by hand.
With Biometrics on, its only input is whether you are in bed, which starts
the cool-down once you have been in bed for 20 minutes, but not before
bedtime and never later than two hours after it.

A rhythm can also turn a side off "When I get up": about 10 minutes after
you get up, and no later than 3 hours past the scheduled off time. It works
in either mode, and a rhythm set by hand keeps its last scheduled
temperature until then. If Nightstand stops, such a side goes off about 15
minutes after its scheduled off time, or within about 15 minutes of
Nightstand stopping if it is already being kept on past it; while its
schedule is paused, it goes off at the latest off time.

Both rely on presence, which in a shared bed can mistake the other sleeper
for you. The [timings](VALIDATION.md#smart-schedule) are my own estimates,
and the studies under "The research behind it" in the app didn't test this
curve. It is not medical advice.

## Suggestions from your changes

On by default, under Settings > Features next to Rhythms. While it is on,
Nightstand writes down each temperature change made by hand during a
rhythm: when, what the bed was at, what was set and what the rhythm
planned. Changes from the cover and from other apps on your network count
too. After 5 nights, a change made the same way on half or more of a
rhythm's last 14 nights shows on the Schedule page with the nights behind
it, and one action adds it to the rhythm. Nothing changes until you add it.
Each rhythm's card on the Schedule page draws its schedule and, where a
typical night of the last 14 differs from it, what the bed was set to
instead, with one sentence saying what half or more of the nights did. For
that, Nightstand also writes down what the schedule set during each rhythm
night.

The notes stay on the Pod for 90 days. Delete notes in Settings removes
them. Neither the notes nor the Smart Schedule history is part of a backup,
and a reset deletes both. The
[rule and its limits](VALIDATION.md#suggestions-from-your-changes) are
written up with the other checks.
