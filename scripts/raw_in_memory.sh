#!/bin/bash
# Starts Eight Sleep's firmware in a memory folder (/run/nightstand-raw), so
# the RAW sensor files it writes every 15 minutes stay off the flash, for the
# Features switch "Keep raw sensor data in memory". Every other entry of
# /persistent is linked into the folder. A systemd drop-in runs "prepare"
# before each firmware start; when prepare fails for any reason the firmware
# starts the stock way. disable copies the RAW files to the archive on flash.
# Usage: raw_in_memory.sh enable|disable|status   (run as root)
# To undo now: bash /usr/local/lib/nightstand/raw-in-memory/raw_in_memory.sh disable
set -u
export PATH="/usr/sbin:/sbin:/usr/bin:/bin"

PERSIST=/persistent
RAM=/run/nightstand-raw
HOME_DIR=/usr/local/lib/nightstand/raw-in-memory
DROPIN_DIR=/etc/systemd/system/frank.service.d
FRANK_SH=/opt/eight/bin/frank.sh
STOCK_EXEC=/opt/eight/bin/frank.sh
FRANK_SHELL=/bin/bash
FRANK_OWNER=0
# Only marks a start script as tested; support comes from its shape.
KNOWN="f2da55476a6da2f4e12e74821f8ad3db792a39a3a2e72c83e27ab362b7074f55"
COPY=/run/nightstand-frank.sh
ARCHIVE=/persistent/free-sleep-data/raw-archive
STAMP=/persistent/free-sleep-data/raw-in-memory.stamp
STARTS=/run/nightstand-raw-starts
FALLBACK_MARK=/usr/local/lib/nightstand/raw-in-memory/raw-in-memory-fallback
START_MAX=3
START_WINDOW_S=900
SYSTEMCTL=systemctl
MOUNT=mount
UMOUNT=umount
MOUNTPOINT=mountpoint
PROC=/proc
MEMINFO=/proc/meminfo
AS_DAC="sudo -n -u dac"
ROOT_UID=0

if [ "${NIGHTSTAND_TEST:-}" = 1 ]; then
  [ "$(id -u)" -ne 0 ] || { echo "raw_in_memory.sh: test overrides are refused as root"; exit 2; }
  PERSIST=${NIGHTSTAND_PERSISTENT:-$PERSIST}
  RAM=${NIGHTSTAND_RAW_RAM:-$RAM}
  HOME_DIR=${NIGHTSTAND_RAW_HOME:-$HOME_DIR}
  DROPIN_DIR=${NIGHTSTAND_FRANK_DROPIN_DIR:-$DROPIN_DIR}
  FRANK_SH=${NIGHTSTAND_FRANK_SH:-$FRANK_SH}
  STOCK_EXEC=${NIGHTSTAND_FRANK_EXEC:-$STOCK_EXEC}
  FRANK_SHELL=${NIGHTSTAND_FRANK_SHELL:-$FRANK_SHELL}
  FRANK_OWNER=${NIGHTSTAND_FRANK_OWNER:-$FRANK_OWNER}
  KNOWN=${NIGHTSTAND_FRANK_KNOWN:-$KNOWN}
  COPY=${NIGHTSTAND_FRANK_COPY:-$COPY}
  ARCHIVE=${NIGHTSTAND_RAW_ARCHIVE:-$ARCHIVE}
  STAMP=${NIGHTSTAND_RAW_STAMP:-$STAMP}
  STARTS=${NIGHTSTAND_RAW_STARTS:-$STARTS}
  FALLBACK_MARK=${NIGHTSTAND_RAW_FALLBACK:-$FALLBACK_MARK}
  SYSTEMCTL=${NIGHTSTAND_SYSTEMCTL:-$SYSTEMCTL}
  MOUNT=${NIGHTSTAND_MOUNT_BIN:-$MOUNT}
  UMOUNT=${NIGHTSTAND_UMOUNT_BIN:-$UMOUNT}
  MOUNTPOINT=${NIGHTSTAND_MOUNTPOINT_BIN:-$MOUNTPOINT}
  PROC=${NIGHTSTAND_PROC:-$PROC}
  MEMINFO=${NIGHTSTAND_MEMINFO:-$MEMINFO}
  AS_DAC=${NIGHTSTAND_AS_DAC:-$AS_DAC}
  ROOT_UID=${NIGHTSTAND_ROOT_UID:-$ROOT_UID}
else
  # record_stock.sh reads these, and sudo keeps the caller's environment.
  unset NIGHTSTAND_STOCK_DIR NIGHTSTAND_ROOT
fi
DROPIN="$DROPIN_DIR/20-nightstand-raw-in-memory.conf"

hash_of() { sha256sum < "$1" 2>/dev/null | cut -d' ' -f1; }
known() { [ -n "$1" ] && case " $KNOWN " in *" $1 "*) return 0 ;; esac; return 1; }
hash_known() { [ -f "$FRANK_SH" ] && known "$(hash_of "$FRANK_SH")"; }
owner_ok() { [ -n "$(find "$1" -maxdepth 0 -type f -user "$FRANK_OWNER" ! -perm -020 ! -perm -002 2>/dev/null)" ]; }
LINE_RE='([A-Za-z_][A-Za-z0-9_]*=[A-Za-z0-9_./:,+=-]* )*exec /[A-Za-z0-9_./+-]+'
# $1 is frank.sh as it runs from folder $2, and $3 the hash of the stock file. It needs the recorded shebang and one
# "cd <folder> && <plain assignments> exec <absolute path>" line. prepare rewrites only that cd, so nothing may run
# around it: the line is last and only comments or blank lines come before it, unless the whole file is a tested one.
shape_ok() {
  [ "$(head -n 1 "$1")" = '#!/usr/bin/env bash' ] && [ "$(grep -c "^cd $2 && " "$1")" = 1 ] \
    && grep -Eqx "cd $2 && $LINE_RE" "$1" || return 1
  known "$3" && return 0
  tail -n 1 "$1" | grep -Eqx "cd $2 && $LINE_RE" && ! sed '1d;$d' "$1" | grep -Evq '^[[:space:]]*(#.*)?$'
}
# ExecStart values as systemd reads them, which ignores space around the key and the value.
exec_starts() { sed -n 's/^[[:space:]]*ExecStart[[:space:]]*=[[:space:]]*//p' "$1" 2>/dev/null | sed 's/[[:space:]]*$//'; }
# The unit runs frank.sh itself, and no drop-in but this one replaces that.
unit_starts_frank() {
  local unit p
  unit=$($SYSTEMCTL show -p FragmentPath --value frank.service 2>/dev/null)
  [ -f "$unit" ] && [ "$(exec_starts "$unit")" = "$STOCK_EXEC" ] || return 1
  for p in $($SYSTEMCTL show -p DropInPaths --value frank.service 2>/dev/null); do
    [ "$p" = "$DROPIN" ] || ! grep -Eq '^[[:space:]]*ExecStart[[:space:]]*=' "$p" 2>/dev/null || return 1
  done
}
start_script() {
  command -v "$SYSTEMCTL" >/dev/null 2>&1 && command -v "$MOUNTPOINT" >/dev/null 2>&1 && [ -d "$PROC" ] \
    && unit_starts_frank && owner_ok "$FRANK_SH" && shape_ok "$FRANK_SH" "$PERSIST" "$(hash_of "$FRANK_SH")"
}
# Entries the firmware made in the memory folder instead of writing through a link, SEQNO.RAW included.
strays() {
  find "$RAM" -mindepth 1 -maxdepth 1 ! -type l \( -name SEQNO.RAW -o ! -name '*.RAW' \) ! -name .active ! -name ram-archive \
    2>/dev/null
}
# Copies file $1 to the same name in /persistent, only over a plain file or nothing, and renames a full copy over it,
# so no directory, link or hard link there is followed and a failed copy leaves the old file. With $2 = keep, an
# existing flash copy wins.
put_back() {
  local dest="$PERSIST/${1##*/}" tmp
  [ -f "$1" ] && [ ! -L "$1" ] || return 1
  if [ -e "$dest" ] || [ -L "$dest" ]; then
    [ "${2:-}" != keep ] && [ -f "$dest" ] && [ ! -L "$dest" ] || return 1
  fi
  tmp=$(mktemp "$dest.XXXXXX") || return 1
  cp -p "$1" "$tmp" 2>/dev/null && mv -f "$tmp" "$dest" || { rm -f "$tmp"; return 1; }
}
raw_folder() { if [ -e "$RAM/.active" ]; then echo "$RAM"; else echo "$PERSIST"; fi; }
recent_raw() { find "$1" -maxdepth 1 -type f -name '*.RAW' ! -name SEQNO.RAW -mmin "-$2" 2>/dev/null; }
supported() { start_script && [ "$(recent_raw "$(raw_folder)" 40 | wc -l)" -ge 2 ]; }
size_mb() {
  local files f n big=0
  files=$(recent_raw "$1" 120)
  if [ -n "$files" ]; then
    for f in $(ls -t $files | tail -n +2); do
      n=$(wc -c < "$f")
      [ "$n" -gt "$big" ] && big=$n
    done
  fi
  n=$(( (big * 12 + 1048575) / 1048576 ))
  [ "$n" -lt 64 ] && n=64
  echo "$n"
}

# The server user owns the stamp's folder, so a fresh file is linked in by name and no link there is followed.
stamp() {
  local tmp
  tmp=$(mktemp "$STAMP.XXXXXX" 2>/dev/null) || return
  ln -fn "$tmp" "$STAMP" 2>/dev/null
  rm -f "$tmp"
}
giveup() {
  local p
  # The firmware last ran in memory, so what it changed there goes back to flash before it starts on flash.
  if [ -e "$RAM/.active" ]; then
    strays | while read -r p; do put_back "$p" && rm -f "$p"; done
  fi
  rm -f "$RAM/.active"
  stamp
  $SYSTEMCTL --no-block try-restart free-sleep-stream.service 2>/dev/null
  exit 1
}

prepare() {
  local now size p name
  [ -e "$FALLBACK_MARK" ] && giveup
  now=$(date +%s)
  { awk -v since=$((now - START_WINDOW_S)) -v now="$now" '$1 > since && $1 <= now' "$STARTS" 2>/dev/null; echo "$now"; } 2>/dev/null > "$STARTS.new" \
    && mv -f "$STARTS.new" "$STARTS"
  # The server's health check may be down; this many starts means the firmware is not staying up in memory.
  if [ "$(wc -l 2>/dev/null < "$STARTS" || echo 0)" -gt "$START_MAX" ]; then
    echo restart-loop > "$FALLBACK_MARK" 2>/dev/null
    giveup
  fi
  size=$(sed -n 's/^SIZE_MB=\([0-9]\{2,3\}\)$/\1/p' "$HOME_DIR/raw-in-memory.conf" 2>/dev/null)
  [ -n "$size" ] || giveup
  # frank.sh is read once, into the root copy in /run, and that copy is what gets checked and run.
  owner_ok "$FRANK_SH" && sed 's#^cd '"$PERSIST"' && #cd '"$RAM"' \&\& #' "$FRANK_SH" > "$COPY" && chmod 755 "$COPY" \
    && shape_ok "$COPY" "$RAM" "$(sed 's#^cd '"$RAM"' && #cd '"$PERSIST"' \&\& #' "$COPY" | sha256sum | cut -d' ' -f1)" \
    && $MOUNTPOINT -q "$PERSIST" || giveup
  if ! $MOUNTPOINT -q "$RAM"; then
    mkdir -p "$RAM" && $MOUNT -t tmpfs -o "size=${size}M,mode=0755,nosuid,nodev" tmpfs "$RAM" || giveup
  fi
  # Without the marker the firmware last ran on flash, so these are older than the flash copies.
  [ -e "$RAM/.active" ] || strays | while read -r p; do rm -f "$p"; done
  # A file the firmware left here would hide the flash copy at every start; the server turns the switch off for it.
  # The firmware is not running during its own start, so the newest copy goes back to flash first.
  if [ -n "$(strays)" ]; then
    strays | while read -r p; do put_back "$p" && rm -f "$p"; done
    giveup
  fi
  for p in "$PERSIST"/* "$PERSIST"/.[!.]*; do
    [ -e "$p" ] || [ -L "$p" ] || continue
    name=${p##*/}
    case $name in
      SEQNO.RAW) ;;
      *.RAW|.active|ram-archive) continue ;;
    esac
    [ -e "$RAM/$name" ] && [ ! -L "$RAM/$name" ] && continue
    ln -sfn "$p" "$RAM/$name" || giveup
  done
  touch "$RAM/.active" || giveup
  # The stream picks its RAW folder once at start, and after a reboot it may start before this.
  $SYSTEMCTL --no-block try-restart free-sleep-stream.service
  exit 0
}

status() {
  local sup=no shape=no tested=no enabled=no active=no size=0 used=0 pid=0 fds=0 stray=0 fell_back=no
  supported && sup=yes
  start_script && shape=yes
  hash_known && tested=yes
  [ -f "$DROPIN" ] && enabled=yes
  [ -e "$RAM/.active" ] && active=yes
  if $MOUNTPOINT -q "$RAM" 2>/dev/null; then
    read -r size used < <(df -kP "$RAM" | awk 'NR == 2 { print $2, $3 }')
  fi
  command -v "$SYSTEMCTL" >/dev/null 2>&1 && pid=$($SYSTEMCTL show -p MainPID --value frank.service 2>/dev/null)
  case $pid in ''|*[!0-9]*) pid=0 ;; esac
  [ "$pid" -gt 0 ] && [ -d "$PROC/$pid/fd" ] && fds=$(( $(ls "$PROC/$pid/fd" 2>/dev/null | wc -l) ))
  [ -d "$RAM" ] && stray=$(( $(strays | wc -l) ))
  [ -e "$FALLBACK_MARK" ] && fell_back=yes
  printf 'supported=%s\nstart_script=%s\ntested=%s\nenabled=%s\nactive=%s\nsize_kb=%s\nused_kb=%s\npid=%s\nfds=%s\nstray=%s\nfell_back=%s\n' \
    "$sup" "$shape" "$tested" "$enabled" "$active" "${size:-0}" "${used:-0}" "$pid" "$fds" "$stray" "$fell_back"
}

disable() {
  local dest f kept=yes started=yes
  if [ -f "$DROPIN" ]; then
    rm -f "$DROPIN"
    $SYSTEMCTL daemon-reload
  fi
  rm -f "$STARTS" "$FALLBACK_MARK"
  # No marker means the firmware is already running the stock way; restarting it would stop heating for nothing.
  if [ -e "$RAM/.active" ]; then
    stamp
    # Stopped while files it replaced in memory go back over the older flash copies, so it starts on the newest.
    # A signal or timeout before the start must not leave it stopped, with heating and cooling off.
    # The stream restart moves it off the memory folder once the marker is gone.
    trap 'rm -f "$RAM/.active"; $SYSTEMCTL --no-block start frank.service; $SYSTEMCTL --no-block try-restart free-sleep-stream.service' EXIT
    trap 'exit 1' HUP INT TERM
    $SYSTEMCTL stop frank.service
    strays | while read -r f; do put_back "$f"; done
    rm -f "$RAM/.active"
    if $SYSTEMCTL start frank.service; then
      # The firmware is on flash again; a stop during the copy below must still move the stream off the memory folder.
      trap '$SYSTEMCTL --no-block try-restart free-sleep-stream.service' EXIT
    else
      started=no
      echo "the firmware did not start again"
    fi
  fi
  if [ -d "$RAM" ]; then
    find "$RAM" -mindepth 1 -maxdepth 1 -type f ! -name '*.RAW' ! -name .active | while read -r f; do put_back "$f" keep; done
    if [ -n "$(find "$ARCHIVE" -maxdepth 0 -type d -user "$ROOT_UID" 2>/dev/null)" ]; then
      # The root archiver made it, so only root can write it. Root copies from inside it, by name, once it is the real
      # root-owned folder: the server user can rename it but cannot write into it or redirect the copy.
      ( cd -P -- "$ARCHIVE" 2>/dev/null && [ "$(pwd -P)" = "$ARCHIVE" ] \
          && [ -n "$(find . -maxdepth 0 -user "$ROOT_UID" ! -perm -020 ! -perm -002)" ] || exit 1
        find "$RAM" "$RAM/ram-archive" -maxdepth 1 -type f -name '*.RAW' ! -name SEQNO.RAW 2>/dev/null | while read -r f; do
          b=${f##*/}
          # Copied under a hidden name and renamed in, so a killed copy never sits under the real name.
          rm -f -- "./.$b.part"
          if [ ! -e "./$b" ] && [ ! -L "./$b" ]; then
            cp -p -- "$f" "./.$b.part" 2>/dev/null && mv -f -- "./.$b.part" "./$b" || { rm -f -- "./.$b.part"; exit 1; }
          fi
          # A reused name leaves the older file in place, so only the same bytes count as kept.
          cmp -s -- "$f" "./$b" || exit 1
        done ) || kept=no
    else
      # A folder the server user made is written as that user, so root follows no link there.
      if $AS_DAC true 2>/dev/null; then
        dest=$ARCHIVE
        $AS_DAC mkdir -p "$ARCHIVE"
        find "$RAM" "$RAM/ram-archive" -maxdepth 1 -type f -name '*.RAW' ! -name SEQNO.RAW -exec $AS_DAC cp -pn {} "$ARCHIVE"/ \; 2>/dev/null
      else
        dest=$PERSIST
        echo "could not copy as the server user; the RAW files go to $PERSIST"
        find "$RAM" "$RAM/ram-archive" -maxdepth 1 -type f -name '*.RAW' ! -name SEQNO.RAW -exec cp -pn {} "$PERSIST"/ \; 2>/dev/null
      fi
      # The server user compares its own folder; root sizes the flash copies without opening them or following a link.
      while read -r f; do
        if [ "$dest" = "$ARCHIVE" ]; then
          $AS_DAC cmp -s -- "$f" "$dest/${f##*/}" < /dev/null || kept=no
        else
          [ -n "$(find "$dest/${f##*/}" -maxdepth 0 -type f ! -size -"$(wc -c < "$f" | tr -d ' ')"c 2>/dev/null)" ] || kept=no
        fi
      done < <(find "$RAM" "$RAM/ram-archive" -maxdepth 1 -type f -name '*.RAW' ! -name SEQNO.RAW 2>/dev/null)
    fi
  fi
  $SYSTEMCTL try-restart free-sleep-stream.service
  # A failed start keeps the exit trap, which queues another start.
  [ "$started" = no ] || trap - EXIT HUP INT TERM
  if [ "$kept" = no ]; then
    echo "the memory folder stays until the next restart"
    rm -rf "$HOME_DIR" "$COPY"
    exit 1
  fi
  if [ -d "$RAM" ] && ! $UMOUNT "$RAM" 2>/dev/null && $MOUNTPOINT -q "$RAM" 2>/dev/null; then
    echo "the memory folder stays until the next restart"
  fi
  rm -rf "$HOME_DIR" "$COPY"
  [ "$started" = yes ]
}

enable() {
  local size avail tmp i=0
  supported || { echo "Keeping raw sensor data in memory is not supported on this Pod."; exit 3; }
  # Already on: only the root copy is refreshed, so a newer release's prepare and disable take over.
  if [ -f "$DROPIN" ] && [ -e "$RAM/.active" ]; then
    install -m 755 "${BASH_SOURCE[0]}" "$HOME_DIR/raw_in_memory.sh"
    exit 0
  fi
  size=$(size_mb "$(raw_folder)")
  [ "$size" -le 160 ] || { echo "The RAW files are too large to keep in memory."; exit 3; }
  avail=$(awk '/^MemAvailable:/ { print $2 }' "$MEMINFO" 2>/dev/null)
  case $avail in ''|*[!0-9]*) avail=0 ;; esac
  [ "$avail" -ge $(( (size + 512) * 1024 )) ] || { echo "Not enough free memory."; exit 3; }
  bash "$(dirname "${BASH_SOURCE[0]}")/record_stock.sh" frank
  install -d -m 755 "$HOME_DIR" && install -m 755 "${BASH_SOURCE[0]}" "$HOME_DIR/raw_in_memory.sh" \
    && echo "SIZE_MB=$size" > "$HOME_DIR/raw-in-memory.conf" || exit 1
  rm -f "$STARTS" "$FALLBACK_MARK"
  mkdir -p "$DROPIN_DIR" || exit 1
  tmp=$(mktemp "$DROPIN.XXXXXX") || exit 1
  if ! printf '%s\n' '# Written by Nightstand. "raw_in_memory.sh disable" removes it.' '[Service]' 'ExecStart=' \
    "ExecStart=/bin/sh -c '/bin/bash $HOME_DIR/raw_in_memory.sh prepare && exec $FRANK_SHELL $COPY; exec $STOCK_EXEC'" \
    > "$tmp" || ! chmod 644 "$tmp" || ! mv -f "$tmp" "$DROPIN"; then
    rm -f "$tmp"
    exit 1
  fi
  $SYSTEMCTL daemon-reload
  $SYSTEMCTL restart frank.service
  while [ ! -e "$RAM/.active" ] && [ "$i" -lt 30 ]; do
    sleep 1
    i=$((i + 1))
  done
  $SYSTEMCTL try-restart free-sleep-stream.service
  [ -e "$RAM/.active" ] && exit 0
  echo "The firmware did not start in memory; turning it off."
  ( disable ) >/dev/null
  exit 1
}

command=usage
[ $# -eq 1 ] && command=$1
case "$command" in
  enable) enable ;;
  disable) disable ;;
  status) status ;;
  prepare) prepare ;;
  *) echo "Usage: raw_in_memory.sh enable|disable|status"; exit 2 ;;
esac
