# How the sleep numbers were checked

Nightstand's sleep numbers are estimates from bed sensors, not medical
measurements, so please don't use them for health decisions.

**Some evidence behind it:** heart rate and, with New sleep tracking on,
breathing rate and bed entry and exit times. See the
[results](#results-at-a-glance).

**Not to rely on**

- **HRV, sleep stages, time asleep and the sleep score.** The app doesn't show
  them.
- **Whose heartbeat it is in a shared bed.** One side can carry the other
  sleeper's heart rate.
- **The heart rate and breathing figures below, for a Pod.** No reference
  device has been worn on a Pod, so there is no accuracy figure for one.

I have one Pod 5, in one bed, with two sleepers. That is not a study, and the
numbers may not hold for other people, mattresses or Pod models.

Sections: [heart rate](#heart-rate) · [breathing rate](#breathing-rate) ·
[HRV](#hrv) · [presence](#presence-with-new-sleep-tracking) ·
[two people in one bed](#two-people-in-one-bed) ·
[stages and score](#sleep-stages-time-asleep-and-the-sleep-score) ·
[Smart Schedule](#smart-schedule) ·
[Suggestions](#suggestions-from-your-changes) · [limits](#limits) ·
[the dataset](#the-public-dataset)

## Results at a glance

| What | Checked against | Result |
| --- | --- | --- |
| Heart rate, default tracking | Chest strap, public dataset, 22 people | Off by about 2.8 bpm on average |
| Heart rate, New sleep tracking | Same | Off by about 1.3 bpm, with a value for fewer minutes |
| Breathing rate, New sleep tracking | Breathing belt, public dataset, 22 people | Off by about 0.4 breaths per minute |
| Breathing rate, default tracking | Same | No better than a fixed guess, so not shown |
| HRV | Chest strap, public dataset | Missed a bar set before testing, so not shown |
| Presence, New sleep tracking | Both sleepers' notes, 7 nights, one Pod 5 | Within 9 minutes on every night but one |
| Sleep stages and score | Nothing | Not validated, not shown |

bpm is beats per minute. The [public dataset](#the-public-dataset) used a
different sensor under a mattress, with one sleeper per bed.

## Heart rate

| On the public dataset | Default tracking | New sleep tracking |
| --- | --- | --- |
| Average error | 2.8 bpm (95% interval 2.5 to 3.1) | 1.3 bpm |
| Minutes with a value | all | about 84% |
| Within 3 bpm of the strap | 69% of minutes | 90% of minutes |
| Range across people | 1.8 to 3.9 bpm | about 0.9 to 2.2 bpm |

For comparison, guessing each person's own average for every minute would be
off by 4.4 bpm, and one number for everyone by 7.4. The interval comes from
resampling people.

About the newer estimator:

- It was built partly on this dataset. On six people held back, its error was
  about 1.2 bpm.
- It reads about 1 bpm low on average, mostly in minutes with movement or
  waking.
- It leaves a minute blank when there is too much movement or its estimates
  disagree.
- Rates above 100 bpm are essentially untested, because the dataset has only a
  handful of such minutes.

On my Pod, with New sleep tracking, about three quarters of in-bed minutes got
a heart rate. With no reference there, I can't say how accurate they were.

## Breathing rate

With New sleep tracking, breathing rate was off by about 0.4 breaths per
minute against the belt (correlation 0.97), and about the same on the people
held back from development. It gives a value for about two thirds of
minutes.

The default tracking's estimate was off by about 2.7 breaths per minute, while
guessing one number for everyone would be off by 2.5, so the app doesn't show
it.

## HRV

The app shows no HRV (heart rate variability), because neither estimate was
good enough. It needs the timing of each heartbeat, which a bed sensor sees
much less clearly than a chest strap.

- The default tracking's estimate (SDNN) was off by 41.9 ms on average,
  worse than guessing one number for everyone (30.2 ms) or each person's own
  average (24.8 ms).
- For the newer estimate, I wrote down a bar before testing it: on people held
  back from development, RMSSD within 8 ms on average and reading no more than
  3 ms high or low overall. Each candidate was scored on those people once.
  The best missed it: off by 8.7 ms and 4.5 ms high, with a value for about a
  fifth of the windows.

Both estimates are still stored.

## Presence with New sleep tracking

I checked New sleep tracking's entry and exit times over seven nights on my
Pod 5 with two sleepers. We each noted when we got into and out of bed, and I
compared the Pod's times with those 22 entries and exits.

- The median difference was 0.6 minutes.
- On every night but one, every entry and exit was within 9 minutes of the
  notes.
- The exception was one morning when a note was 27 minutes earlier than both
  New sleep tracking and the vibration sensor. The sleeper was up but folding
  the blankets on the bed, and the Pod counted that as in bed and recorded
  heart rate for a few of those minutes. I count it as a miss: New sleep
  tracking can't tell lying in bed from moving about on top of it.

Over the same nights, old tracking split each side's night into many short
pieces, and New sleep tracking kept each side's night whole. Old tracking's
vibration sensor picks up both sleepers, so one person getting in or out can
show up on both sides
([how New sleep tracking differs](../biometrics/BIOMETRICS.md#new-sleep-tracking-beta)).

![Before and after: vibration and capacitance readings for each side, and when each side read as occupied under the old and new tracking](presence-before-after.png)

One of those nights, old tracking against new. The labels come from New
sleep tracking, not from the notes.

Heart rate, breathing, stages and the score weren't part of this check.
Other Pod models, other households, and a Pod 5 with the older capacitance
records haven't been checked against anyone's notes. One Pod 3 was checked
only by replaying recordings ([details](CALIBRATION.md#new-sleep-tracking)).

## Two people in one bed

One sleeper's heartbeat reaches the other side's sensor as a weaker echo.

- **One side empty, default tracking.** An empty side can read as occupied and
  carry the partner's values.
- **One side empty, New sleep tracking.** A side's heart rate and breathing
  are recorded only while that side reads as occupied. In the minutes on my
  Pod where one side was empty and the other wasn't, it recorded nothing for
  the empty side (0 of 215 minutes); the heart-rate estimator on its own would
  have given a value, usually the other sleeper's, in about 45% of them.
- **Both in bed.** The two sides read the same heart rate, within 1 bpm, in
  about 15% of minutes, against about 11% expected by chance, over about
  1,200 minutes. That suggests one side sometimes picks up the other's
  heartbeat.

Nightstand has a rule meant to keep a shared heartbeat on the side it belongs
to, but my checks couldn't show that it picks the right side. That needs a
reference worn by each sleeper.

## Sleep stages, time asleep and the sleep score

None has been compared with any reference, and the app shows none of them.

- **Sleep stages:** the rules gave every night roughly the same shares of deep
  sleep and REM.
- **Time asleep:** the rule for when sleep starts counted 1.3 to 4 hours at
  the start of the night as awake on 10 of 16 nights from my Pod (each side
  counted separately), so the app shows time in bed instead.
- **Sleep score:** not shown for now. It only reflected time in bed and trips
  out of bed. It's still in the API.

## Smart Schedule

Smart Schedule's [timings](FEATURES.md#smart-schedule) are my own estimates.
Automated tests cover the rules ([TESTING.md](TESTING.md)). I checked "When
I get up" on my Pod 5: the side stayed on while I was in bed and turned off
after I got up, and its firmware timer turned it off with the server
stopped.

I haven't checked whether the curve changes anyone's sleep, or measured how
long the cover takes to reach a new temperature. The studies listed in the app
used other beds and didn't test this curve. Both features rely on presence,
which in a shared bed can mistake the other sleeper for you.

## Suggestions from your changes

**What was checked:** the timing rule and the night counting, against the July
and August log lines of my own Pod. Those lines carry no temperatures, so no
suggested temperature was checked. I haven't checked whether adding a
suggestion changes anyone's sleep.

**What can go wrong:**

- Changes from other apps and automations look the same as your own. In a
  household with an automation that sets its own temperatures, leave
  [Adjust automatically](FEATURES.md#adjust-automatically) off.
- Suggestions you review count a night even if the bed was empty, unless it is
  left out in the notes.
- Adjust automatically skips nights New sleep tracking read empty or gave no
  reading, but in a shared bed it can still mistake the other sleeper for you.
  Its 3°F, 96°F and one-per-week limits are my own choices, not tested values.

**The full rule:**

- A change is suggested once a rhythm has 5 ended nights and the same change,
  in the same direction and within about two hours, was made on half or more
  of its last 14 nights. Once shown it stays until fewer than 4 in 10 of those
  nights agree.
- From 7 nights, a change made on about 4 in 10 nights, and on at least 3, is
  offered more quietly, as a line under Suggestions with a Review button.
- Suggested times and temperatures are the middle values of the nights behind
  them, rounded, so they are estimates.

## The public dataset

Li et al. (2024) recorded healthy adults aged 19 to 27 sleeping alone on a
mattress with a vibration sensor underneath, while they wore a Polar chest
strap or a breathing belt.

- **People:** 22 wore the strap (42 nights) and 22 wore the belt (53 nights).
  They weren't all the same people, and heart rate and breathing were never
  scored on the same person.
- **Method:** I ran Nightstand's estimators on that sensor's signal and
  compared them with the strap and the belt, in 60-second windows for heart
  rate and breathing and 5-minute windows for HRV.
- **What it can't test:** a Pod's own sensor, which sits on top of the
  mattress, or what a second sleeper or the Pod's pump does to the signal.
- **A correction:** the published sensor values appeared to have lost the
  upper byte of some samples. Before scoring, I corrected each affected sample
  to the value closest to its neighbours. Without the correction, every method
  looked much worse; those numbers aren't used anywhere.

The analysis was done offline, with the AI coding tools I use for much of
Nightstand.

## Limits

Besides those [at the top](#how-the-sleep-numbers-were-checked):

- Older adults, people with heart conditions, and very low or high heart rates
  aren't represented in the public dataset.
- The newer estimators' CPU and memory use was measured on a computer, not
  on a Pod.

What would help: chest-strap or watch nights on a Pod with both sides
occupied, notes from Pod 3, Pod 4 and Pod 6 owners, and any night where New
sleep tracking misses a real exit or invents one.

## Upstream free-sleep's comparison

Upstream [free-sleep](https://github.com/throwaway31265/free-sleep) compared
its own heart-rate estimate with reference devices, mostly Apple Watches, over
33 nights from six people. The table reproduces
[its summary](https://github.com/throwaway31265/free-sleep#biometrics-). It
covers that code, not Nightstand's later changes, and can't be compared with
the figures above.

| Across 33 nights | Average | Best | Worst |
| --- | --- | --- | --- |
| RMSE (beats per minute) | 2.88 | 1.45 | 7.63 |
| MAE (beats per minute) | 1.83 | 1 | 5.77 |
| Correlation | 80.8% | 95% | 27% |

## Data and credits

- Li, Yong-Xian; Huang, Jiong-Ling; Yang, Zhao-Yang; Shen, Yan-Fei (2024).
  *A ballistocardiogram dataset with reference sensor signals in long-term
  natural sleep environments.* figshare.
  https://doi.org/10.6084/m9.figshare.26013157.v1, licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Paper: Li, Y.-X.,
  Huang, J.-L., Yao, X.-Y. et al., *Scientific Data* 11, 1091 (2024),
  https://doi.org/10.1038/s41597-024-03950-5. Changes made before scoring:
  the sample correction described above, aligning the sensor and reference
  clocks, and splitting into windows. The dataset isn't redistributed here;
  only my scores are.
