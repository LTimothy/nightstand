#!/bin/bash
export PATH="/usr/sbin:/sbin:/usr/bin:/bin"
SYSTEMCTL=systemctl
# Test overrides only: sudo may keep the caller's environment, so root never reads them.
if [ "${NIGHTSTAND_TEST:-}" = 1 ]; then
  [ "$(id -u)" -ne 0 ] || { echo "disable_biometrics: test overrides are refused as root" >&2; exit 2; }
  SYSTEMCTL="${NIGHTSTAND_SYSTEMCTL:-$SYSTEMCTL}"
fi

# systemd refuses to stop a unit that does not load, even one that is not
# running, so the stream's state decides.
"$SYSTEMCTL" stop free-sleep-stream
case "$("$SYSTEMCTL" is-active free-sleep-stream 2>/dev/null)" in
  inactive|failed|unknown) ;;
  *) exit 1 ;;
esac
"$SYSTEMCTL" disable free-sleep-stream
