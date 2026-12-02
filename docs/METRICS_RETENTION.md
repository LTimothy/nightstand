# Metrics retention

Settings > Features > Storage has two independent switches, checked daily
even when Biometrics is off:

- Low-disk protection is on by default. It runs only below 150 MiB available
  on the data filesystem (`/persistent` on a Pod) and deletes the oldest
  detailed vitals first, in transactions of at most 1,000 rows, rechecking
  filesystem space and SQLite reusable pages after each. A transaction that
  passes its three-second timeout rolls back, logs why once, and ends that
  day's run; earlier batches stay committed. It stops when the filesystem is
  healthy, reusable pages reach 16 MiB, nothing eligible is left, or 100
  batches have run, and the next daily check can continue. It keeps at least
  48 hours of detail and each side's two latest recorded nights (even across
  a long absence), and doesn't trim the start of a night that overlaps that
  window. Once no detailed vitals are left to delete, it deletes movement
  older than that window for nights whose saved summary has sleep stages, in
  the same batches. Those nights keep their stages. After that, it deletes
  the oldest temperature history outside the same protected window.
- Delete detail after 30 days is off by default. It deletes only detailed
  vitals older than 30 days, with the same protected nights and batches. It
  never deletes movement.

Neither switch deletes nightly summaries, sleep records or scores.

## What a pruned night keeps

Before a night's first detail deletion, the same transaction writes its complete
vitals summary to the `vitals_summaries` table; if that write fails, the
detail stays. The summary keeps sums, counts and extrema for heart rate,
filtered HRV, legacy breathing and the newer breathing estimate, plus the
positive-only averages the app shows and the lowest positive heart rate
used by the score (with the score route's one-minute boundary tolerance).
Partial batches never replace a full summary with one built from the
remaining detail. The stage summary API keeps its epochs and totals for
recorded nights within its 48-hour request limit.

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
