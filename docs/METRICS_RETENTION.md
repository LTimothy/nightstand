# Metrics retention

How long Nightstand keeps sleep data on the Pod. Read it before you change
either deletion switch under Settings > Features > Storage.

| Data | Kept for |
| --- | --- |
| Nightly summaries, sleep records and scores | Neither switch deletes them |
| Detailed vitals | Until low-disk protection needs the space, or 30 days with that switch on |
| Movement | Until low-disk protection needs the space, and then only for nights with saved sleep stages |
| [Temperature history](#temperature-history) | 365 days, or less when the disk is low |
| [Sensor summaries](#sensor-summaries) | 90 days, or less when the disk is low |
| [Rhythms notes](#rhythms-notes) | 90 days |
| Raw sensor recordings | [14 days by default](../biometrics/BIOMETRICS.md#privacy), or less when the disk is low |

> [!CAUTION]
> Deleted detail can't be recovered, including by a rollback. Switching either
> setting off only stops its future deletions.

## The two switches

Both are checked daily, even when Biometrics is off, and work independently.

**Low-disk protection** is on by default. It runs only below 150 MiB available
on the data filesystem (`/persistent` on a Pod) and deletes, in this order:

1. the oldest detailed vitals
2. once none are left, movement for nights whose saved summary has sleep
   stages (those nights keep their stages)
3. then the oldest temperature history

**Delete detail after 30 days** is off by default. It deletes only detailed
vitals older than 30 days, never movement, with the same protected nights and
batches.

### What is always protected

- At least 48 hours of detail, and each side's two latest recorded nights
  (even across a long absence). The start of a night that overlaps that window
  isn't trimmed.
- The two-night floor counts local wake dates, so two recordings on one date
  are one night. If 100 records can't establish it, the side's detail is kept.

### When low-disk protection stops

It deletes at most 1,000 rows per batch and stops when the filesystem is
healthy, reusable pages reach 16 MiB, nothing eligible is left, or 100 batches
have run.

A batch that passes its three-second timeout rolls back, is logged, and ends
that day's run; earlier batches stay deleted.

## What a pruned night keeps

Before a night's detail is deleted, its vitals summary is saved in the
`vitals_summaries` table. If the save fails, the detail stays.

- **What the summary holds:** what the app's averages and the sleep score need
  for heart rate, HRV and both breathing estimates. It is never rebuilt after
  a partial deletion.
- **What still works:** night views and larger ranges, also after switching
  breathing estimators. The API can still return sleep stages for these
  nights, within its 48-hour request limit.
- **What doesn't:** looking at part of a pruned night or at detail outside
  recorded nights, or recovering minute readings by editing a night's
  boundaries. Older versions don't display the summaries.

## Temperature history

With Biometrics on, a per-minute history for each side: water, the firmware's
target, the cover's surface probes on Pods that report them, ambient, pump
speed, seconds in bed and the largest movement.

- A power cut can lose up to the last 10 minutes.
- Rows older than 365 days are removed daily, at most 1,000 per batch,
  whatever the two switches are set to.
- Low-disk protection removes the oldest history last, and keeps the last two
  nights.
- It takes about 115 MB a year (estimated).

## Sensor summaries

With Biometrics on, the per-second sensor values sleep analysis reads are
saved in 15-minute files under `free-sleep-data/summaries/sec`.

They are kept for 90 days. If space stays low once the RAW archive is empty,
the oldest day goes first, but the newest two days are always kept. The two
switches above don't affect them.

## Rhythms notes

With Suggestions from your changes on, `rhythms-changes.jsonl` in the data
folder keeps hand changes and what the schedule set during each rhythm
night.

Lines older than 90 days are removed when a rhythm night starts. Two sides
come to well under 1 MB. The file is not in backups, neither switch above
touches it, and Delete notes removes it.

## Space and headroom

Deletion doesn't shrink the SQLite file or free filesystem space. It makes
pages reusable by new writes, which limits growth.

- **The stop target** is `freelist_count * page_size >= 16 MiB`, not 150 MiB
  of free filesystem space. If enough reusable pages already exist, low-disk
  protection deletes nothing.
- **How long that lasts:** at roughly one vitals row per minute per side and a
  conservative 1 KiB per row including indexes, vitals grow about 2.8 MiB a
  day, so 16 MiB is about five days. That is an estimate, not a measured Pod
  rate, and doesn't cover RAW files or other processes. Keeping recent nights
  and summaries comes first if too little eligible detail remains.
- **No VACUUM:** it needs room for another copy of the database and can be
  unsafe on an almost-full disk.
