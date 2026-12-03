#!/usr/bin/env bash
# Hardlink RAW piezo files from /persistent/ into a local archive so they
# survive frankenfirmware's rolling-buffer truncation (~75 min).
#
# Background: frankenfirmware (Eight Sleep's proprietary firmware) writes
# one ~6.7 MB RAW file every ~15 min and maintains a fixed-size rolling
# buffer of the most recent N files. After uploading to Eight Sleep's
# cloud (or attempting to, sometimes uploads time out), the firmware
# truncates files older than the buffer window. Net effect: by ~midday,
# the previous night's data is GONE from /persistent/ and the daily
# analyze_sleep job finds nothing.
#
# Hardlinks share inodes: frank's `rm` removes ITS filesystem entry,
# but our entry in the archive folder keeps the inode (the actual data
# bytes) alive until WE delete it. Doesn't break Eight Sleep's cloud
# sync, doesn't double the disk usage (until frank actually deletes,
# the two paths share the same data blocks).
#
# Some firmware (seen on the Pod 3) only deletes a file after uploading it,
# so with the internet blocked its files pile up. The retention and the
# free-space floor below cover the firmware's copies as well, so they can't
# fill the disk.
#
# Run this from a systemd timer every minute. With ~15 min between
# new RAW files, a 1-min cadence has plenty of margin.

set -e

PERSIST=/persistent
ARCHIVE=/persistent/free-sleep-data/raw-archive
CONF=/persistent/free-sleep-data/raw-archive.conf
MIN_FREE_KB=
SUMMARIES=/persistent/free-sleep-data/summaries/sec
SUMMARY_DAYS=90
DAY_GLOB='[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
# The firmware's RAW folder while "Keep raw sensor data in memory" is on.
RAM=/run/nightstand-raw
# The stream writes summaries as the server user, so they are deleted as that user.
AS_DAC="sudo -n -u dac"
# Test overrides only, and never as root.
if [ "${NIGHTSTAND_TEST:-}" = 1 ]; then
  [ "$(id -u)" -ne 0 ] || { echo "archive-raw: test overrides are refused as root"; exit 2; }
  PERSIST=${ARCHIVE_RAW_PERSIST:-$PERSIST}
  ARCHIVE=${ARCHIVE_RAW_DIR:-$ARCHIVE}
  CONF=${ARCHIVE_RAW_CONF:-$CONF}
  MIN_FREE_KB=${ARCHIVE_RAW_MIN_FREE_KB:-}
  SUMMARIES=${ARCHIVE_SUMMARY_DIR:-$SUMMARIES}
  RAM=${ARCHIVE_RAW_RAM:-$RAM}
  AS_DAC=${ARCHIVE_AS_DAC:-$AS_DAC}
fi

# Before the flash pass, so an exit there cannot skip it.
if [ "${1:-}" != ram ] && [ -f "$RAM/.active" ]; then
  bash "${BASH_SOURCE[0]}" ram || echo "archive-raw: WARNING the memory pass failed"
fi

if [ "${1:-}" = ram ]; then
  # About 30 minutes kept in memory. Summaries are left alone: in this pass
  # the archive is often empty, and they can be the only copy of a night.
  PERSIST=$RAM
  ARCHIVE=$RAM/ram-archive
  MINUTES=30
  RETENTION_LABEL=30m
else
  # 14 days by default. The server writes CONF from the retention setting.
  # CONF sits in a directory the server user can write and this script runs as
  # root, so the value is parsed as a bare number and never sourced.
  RETENTION_HOURS=336
  if [ -f "$CONF" ]; then
    conf_hours=$(sed -n 's/^RETENTION_HOURS=\([0-9]\{1,5\}\)$/\1/p' "$CONF" 2>/dev/null | head -1)
    if [ -n "$conf_hours" ] && [ "$conf_hours" -ge 24 ] && [ "$conf_hours" -le 1440 ]; then
      RETENTION_HOURS=$conf_hours
    fi
  fi
  MINUTES=$((RETENTION_HOURS * 60))
  RETENTION_LABEL=${RETENTION_HOURS}h
fi

# The server user owns the data folder and can swap any name in it for a
# link at any time. Root enters $1 one name at a time below the archive's
# parent, refusing a name that resolves anywhere else, and then works only
# by name inside the folder it entered.
BASE=$(dirname -- "$ARCHIVE")
enter() {
  local dir rest=${1#"$BASE"/} part
  case $1 in "$BASE"/?*) ;; *) return 1 ;; esac
  cd -P -- "$BASE" 2>/dev/null || return 1
  dir=$(pwd -P)
  while [ -n "$rest" ]; do
    part=${rest%%/*}
    if [ "$part" = "$rest" ]; then rest=; else rest=${rest#*/}; fi
    cd -P -- "$part" 2>/dev/null && [ "$(pwd -P)" = "${dir%/}/$part" ] || return 1
    dir=${dir%/}/$part
  done
}

mkdir -p "$ARCHIVE"
if ! enter "$ARCHIVE"; then
  echo "archive-raw: refusing to run, $ARCHIVE is or passes through a link"
  exit 1
fi
ARCHIVE=.

# 2 GB by default, but no more than a quarter of the partition: on a ~1 GB
# /persistent a fixed 2 GB floor would empty the archive every run.
if [ -z "$MIN_FREE_KB" ]; then
  MIN_FREE_KB=2097152
  total_kb=$(df -kP "$ARCHIVE" 2>/dev/null | awk 'NR == 2 { print $2 }')
  case $total_kb in
    '' | *[!0-9]*) ;;
    *) [ "$((total_kb / 4))" -ge "$MIN_FREE_KB" ] || MIN_FREE_KB=$((total_kb / 4)) ;;
  esac
fi

# The newest firmware file is the one being written, so it is never removed.
newest=
linked=0
link_failed=0
for src in "$PERSIST"/*.RAW; do
  # Regular files only: the memory folder links to every other /persistent entry.
  [ -f "$src" ] && [ ! -L "$src" ] || continue
  base=$(basename "$src")
  # Skip the firmware's sequencer state file
  [ "$base" = "SEQNO.RAW" ] && continue
  if [ -z "$newest" ] || [ "$src" -nt "$newest" ]; then
    newest=$src
  fi
  dst="$ARCHIVE/$base"
  if [ -e "$dst" ]; then
    [ "$src" -ef "$dst" ] && continue
    # The firmware reuses names after its sequence restarts; the older night
    # moves aside under a name the loaders still read.
    n=1
    while [ -e "$ARCHIVE/${base%.RAW}.$n.RAW" ] || [ -L "$ARCHIVE/${base%.RAW}.$n.RAW" ]; do n=$((n + 1)); done
    { ln -n -- "$dst" "$ARCHIVE/${base%.RAW}.$n.RAW" 2>/dev/null && rm -f -- "$dst"; } || continue
  fi
  if ln -n -- "$src" "$dst" 2>/dev/null; then linked=$((linked + 1)); else link_failed=$((link_failed + 1)); fi
done

# Prune the archive to keep only the last MINUTES of files. The flash
# archive grows by roughly 0.4 GB a day.
pruned=$(($(find "$ARCHIVE" -type f -name '*.RAW' -mmin "+$MINUTES" -print -delete 2>/dev/null | wc -l)))
# Same retention for firmware files it never deleted itself. Top level only,
# since the archive lives under /persistent too.
live_pruned=$(($(find "$PERSIST/" -maxdepth 1 -type f -name '*.RAW' ! -name 'SEQNO.RAW' ! -name "${newest##*/}" -mmin "+$MINUTES" -print -delete 2>/dev/null | wc -l)))

# The biometrics stream's per-second summaries, one folder per UTC day, only
# day folders and never through a symlink. The newest two always stay: a
# night spans two UTC days, and they may be the only copy of it.
old_summary_days() {
  local d days=()
  for d in $DAY_GLOB; do
    [ -d "$d" ] && [ ! -L "$d" ] && days+=("$d")
  done
  [ "${#days[@]}" -gt 2 ] && printf '%s\n' "${days[@]:0:${#days[@]}-2}"
}
summary_pruned=0
summaries_ok=
if [ "${1:-}" != ram ] && ( enter "$SUMMARIES" ); then
  summaries_ok=1
  summary_pruned=$(($( (enter "$SUMMARIES" && old_summary_days | while read -r d; do
    [ -n "$(find "$d" -maxdepth 0 -type d -mtime "+$((SUMMARY_DAYS - 1))")" ] && $AS_DAC rm -rf -- "$d" && echo "$d"
  done) 2>/dev/null | wc -l)))
fi
# Removes the oldest summary day.
drop_summary_day() {
  local d
  enter "$SUMMARIES" || return 1
  d=$(old_summary_days | head -n 1)
  [ -n "$d" ] && $AS_DAC rm -rf -- "$d" && [ ! -e "$d" ]
}

free_kb() {
  df -kP "$ARCHIVE" 2>/dev/null | awk 'NR == 2 { print $4 }'
}

# Keep at least MIN_FREE_KB free on the data partition by dropping the oldest
# archived files first. Sorted by mtime: the firmware's file names are
# sequence numbers, not times. A file the firmware still holds only frees
# space once both links are gone, so its own link goes too, but only when it
# is the same file: names repeat if the firmware's sequence restarts.
floor_pruned=0
avail=$(free_kb)
while [ -n "$avail" ] && [ "$avail" -lt "$MIN_FREE_KB" ]; do
  # A glob loop, not ls output: a name with a newline in it stays one name.
  oldest=
  for f in "$ARCHIVE"/*.RAW; do
    [ -f "$f" ] && [ ! -L "$f" ] || continue
    if [ -z "$oldest" ] || [ "$f" -ot "$oldest" ]; then
      oldest=$f
    fi
  done
  if [ -z "$oldest" ]; then
    # With the archive gone, summary days go oldest first.
    if [ -n "$summaries_ok" ] && ( drop_summary_day ); then
      floor_pruned=$((floor_pruned + 1))
      summary_pruned=$((summary_pruned + 1))
      avail=$(free_kb)
      continue
    fi
    echo "archive-raw: WARNING free space ${avail}KB is below ${MIN_FREE_KB}KB with the archive empty; something else is filling the disk"
    break
  fi
  if [ -n "$newest" ] && [ "$oldest" -ef "$newest" ]; then
    echo "archive-raw: WARNING free space ${avail}KB is below ${MIN_FREE_KB}KB with only the newest RAW file left; something else is filling the disk"
    break
  fi
  base=${oldest##*/}
  livefile="$PERSIST/$base"
  # Root deletes in /persistent here, so only ever a firmware RAW file.
  case $base in
    SEQNO.RAW) ;;
    *.RAW)
      if [ "$oldest" -ef "$livefile" ]; then
        rm -f -- "$livefile"
      fi
      ;;
  esac
  rm -f -- "$oldest"
  floor_pruned=$((floor_pruned + 1))
  avail=$(free_kb)
done

# Quiet on idle, single-line summary on activity (avoids journald spam
# but keeps the timer's output meaningful when something happens).
if [ "$linked" -gt 0 ] || [ "$link_failed" -gt 0 ] || [ "$pruned" -gt 0 ] || [ "$live_pruned" -gt 0 ] || [ "$floor_pruned" -gt 0 ] || [ "$summary_pruned" -gt 0 ]; then
  echo "archive-raw: linked=$linked link_failed=$link_failed pruned=$pruned live_pruned=$live_pruned floor_pruned=$floor_pruned (retention=$RETENTION_LABEL) summary_pruned=$summary_pruned"
fi
