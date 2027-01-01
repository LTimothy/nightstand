# Metrics retention

Two independent switches under Settings > Features > Storage delete old data.
They are checked daily, even when Biometrics is off:

- Low-disk protection is on by default. It runs only below 150 MiB available
  on the data filesystem (`/persistent` on a Pod) and deletes, in this order:
  1. the oldest detailed vitals
  2. once none are left, movement for nights whose saved summary has sleep
     stages (those nights keep their stages)
  3. then the oldest temperature history

  Nothing inside the protected window is deleted: at least 48 hours of detail
  and each side's two latest recorded nights (even across a long absence). It
  doesn't trim the start of a night that overlaps that window. It works in
  transactions of at most 1,000 rows and stops when the filesystem is healthy,
  reusable pages reach 16 MiB, nothing eligible is left, or 100 batches have
  run. A transaction that passes its three-second timeout rolls back, is
  logged, and ends that day's run; earlier batches stay deleted. The next
  daily check can continue.
- Delete detail after 30 days is off by default. It deletes only detailed
  vitals older than 30 days, with the same protected nights and batches. It
  never deletes movement.

Neither switch deletes nightly summaries, sleep records or scores.

## What a pruned night keeps

Before it deletes any of a night's detail, the same transaction saves that
night's vitals summary in the `vitals_summaries` table. If the save fails, the
detail stays. The summary holds what the app's averages and the sleep score
need for heart rate, HRV and both breathing estimates, and it is never
rebuilt from what is left after a partial deletion. The API can still return
sleep stages for these nights, within its 48-hour request limit.

The two-night floor counts local wake dates, so two recordings on one date
are one night. If 100 records can't establish that floor, the side's detail
is kept.

Night views use the saved summary, also after switching breathing
estimators. Larger ranges combine whole, non-overlapping saved nights with
detail outside them. A summary can't rebuild a new slice inside a pruned night or detail
outside recorded nights, and editing a pruned night's boundaries can't
recover its minute readings. Older versions can still use their tables but
don't display the summaries. Rollback can't recover deleted detail.
Switching either setting off stops its future deletions.

## Temperature history

The biometrics service keeps a per-minute temperature history for each side:
water, the firmware's target, the cover's surface probes on Pods that report
them, ambient, pump speed, seconds in bed and the largest movement. It is
saved every 10 minutes, so a power cut can lose up to the last 10 minutes.
The daily check removes rows older than 365 days in batches of at most 1,000,
whatever the two switches are set to. History is about 115 MB a year
(estimated). Low-disk protection also removes the oldest temperature history
after the older detail is gone, keeping the last two nights.

## Sensor summaries

The biometrics service also saves the per-second sensor values sleep analysis
reads, in 15-minute files under `free-sleep-data/summaries/sec`. They are kept
for 90 days, and the newest two days are always kept. When free space stays
below the RAW archive's floor after that archive is empty, the oldest day goes
first. The two switches above don't affect them.

## Space and headroom

Deletion doesn't shrink the SQLite file or free filesystem space. It makes
pages reusable by new writes, which limits growth. The stop target is
`freelist_count * page_size >= 16 MiB`, not 150 MiB of free filesystem
space, and if enough reusable pages already exist, low-disk protection
deletes nothing.

At roughly one vitals row per minute per side and a conservative 1 KiB per
row including indexes, vitals grow about 2.8 MiB a day, so 16 MiB is about
five days. That is an estimate, not a measured Pod rate, and doesn't cover
RAW files or other processes. Keeping recent nights and summaries comes
first if too little eligible detail remains.

The job never runs VACUUM, which needs room for another copy of the
database and can be unsafe on an almost-full disk. Other files filling the
disk still need attention separately.

The summary table is the only schema change. Install and update apply it
through `prisma migrate deploy` like other migrations.

## Rhythms notes

With Suggestions from your changes on, `rhythms-changes.jsonl` in the data
folder keeps hand changes and what the schedule set during each rhythm
night. Lines older than 90 days are removed each time a rhythm night starts.
Two sides come to well under 1 MB at 90 days. The file is not in backups,
neither switch above touches it, and Delete notes removes it.
