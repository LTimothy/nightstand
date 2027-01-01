# Deployment and recovery notes

How to get a Pod working again, and how to deploy unpublished changes. For
published releases, use the
[update instructions](../INSTALLATION.md#updating).

[Recovery](#recovery-options) ·
[Database](#restore-a-database-snapshot) ·
[Failed migrations](#failed-database-migrations) ·
[Automatic recovery](#recovery-after-a-power-loss) ·
[Watchdogs](#health-check-and-watchdogs) ·
[Where things are](#standing-state-to-remember) ·
[Deploying](#development-deployment) ·
[Firewall](#network-behavior)

## Recovery options

| What you see | Do this |
| --- | --- |
| The web app doesn't load, but SSH works | [Read the log and restart](#read-the-log-and-restart), then [roll back](#roll-back-or-replace-the-application) |
| It broke after an update or deploy | In Settings > Software > Recovery, use "Go back to" the previous version. If the app is down, run `ops/rollback.sh` from a clone of this repository |
| The previous version is broken too | `ops/rollback.sh --list`, then `ops/rollback.sh --from <backup-dir-name>` |
| The power went out during an update | Wait: [one recovery attempt](#recovery-after-a-power-loss) runs 45 seconds after boot |
| The log shows Prisma `P3009` | [Fix the failed migration](#failed-database-migrations). Don't reset the database. |
| Sleep data is missing or damaged | [Restore a database snapshot](#restore-a-database-snapshot) |
| You want the hardware watchdog off | Run its [setup script with `--remove`](#hardware-watchdog) |
| SSH doesn't answer either | Use the [serial cable](../INSTALLATION.md#2-connect-to-the-device); see also [boot rescue](../INSTALLATION.md#boot-rescue-and-the-other-boot-slot) |

### Read the log and restart

Run these on your computer, replacing `<POD_IP>` with the Pod's address. They
need root SSH access on port 8822
([installation step 18](../INSTALLATION.md#18-add-an-ssh-config)):

```bash
ssh -p 8822 root@<POD_IP> 'journalctl -u free-sleep -n 100'
ssh -p 8822 root@<POD_IP> 'systemctl restart free-sleep'
```

### Roll back or replace the application

> [!CAUTION]
> Please don't reset a Pod 5 for now. No reset procedure has been checked for
> it yet.

If restarting doesn't help, try these in order. The `ops/` scripts run on your
computer, from the repository root, and connect to `root@eight-pod.local` on
port 8822. For another address, set `POD_HOST` to an SSH config alias that
also gives the port.

1. **Roll back the application.** `ops/rollback.sh` restores the previous tree
   and checks that the device status route answers. Check the version and
   controls yourself.
2. **Restore older application code.** `ops/rollback.sh --list` lists backups;
   `ops/rollback.sh --from <backup-dir-name>` restores that archive and reuses
   installed dependencies. Restore the database and LowDB separately, by hand;
   check compatibility first.
3. **Switch to upstream free-sleep.** Use Settings > Software or, if the app
   is down but SSH works, run `systemctl start free-sleep-revert.service` as
   root on the Pod.
   - It installs the `throwaway31265/free-sleep` commit recorded in
     `releases.json`, or upstream's `main` if there is none. It keeps the
     data folder and prepares compatible settings.
   - It removes Nightstand's own services and hardware watchdog setting, but
     not every system change Nightstand made
     ([switch limits](../docs/COMING_FROM_FREE_SLEEP.md#switching-to-upstream)).
   - There is no in-app route back; use the
     [migration tool](../docs/COMING_FROM_FREE_SLEEP.md) to return.
4. **Restore Eight Sleep software.** The app can't do this. On Pod 3 and Pod 4
   it needs a firmware reset; follow the model-specific
   [procedure](../INSTALLATION.md#going-back-to-the-eight-sleep-app). On Pod 5
   no reset procedure has been checked yet.

Pods switched with a migration tool older than 3.4.0 can lack permissions or
units for Roll back, Switch to upstream and turning biometrics off. The app
reports the missing piece, and a successful update installs it.

### Restore a database snapshot

In-app updates and switches save consistent SQLite snapshots under
`/persistent/free-sleep-database-backups/`.

1. Choose a snapshot compatible with the installed code. Older code backups,
   and the plain copy a deploy makes, can be incomplete if data was still in
   the WAL; check them first.
2. Check that `sqlite-safety.py` is there. Older and upstream trees lack it:
   take a trusted copy from the retained Nightstand tree or its code archive,
   set `SAFETY` to that path, and check it before stopping services.
3. With the bed idle, run this as root on the Pod, replacing the example
   snapshot path.

> [!WARNING]
> Restoring a snapshot replaces newer measurements with the saved data.

```bash
set -e
DB=/persistent/free-sleep-data/free-sleep.db
SNAPSHOT=/persistent/free-sleep-database-backups/<chosen-snapshot>.db
SAFETY=/usr/local/lib/nightstand/live/scripts/sqlite-safety.py
test -f "$SNAPSHOT"
test -f "$SAFETY"
python3 -c 'import sqlite3'
systemctl stop free-sleep free-sleep-stream
python3 "$SAFETY" backup "$DB" "$DB.before-restore-$(date +%Y%m%d-%H%M%S)"
python3 "$SAFETY" checkpoint "$DB"
install -o dac -g dac -m 660 "$SNAPSHOT" "$DB.restore"
mv "$DB.restore" "$DB"
rm -f "$DB-wal" "$DB-shm"
systemctl start free-sleep
```

4. Restart `free-sleep-stream` only if biometrics was on before.
5. Check the logs and the Sleep page.

Restoring code or SQLite, or the migration tool's `--restore`, doesn't restore
settings and schedules; they are in the separate `lowdb/` backup.

**How long snapshots stay.** Code-backup rotation doesn't delete them.
Nightstand keeps the newest three and any from the last week and removes the
rest. Only while `/persistent` has under 512 MB free does it remove
more, oldest first, and never the newest. It leaves files it didn't name, such
as the migration tool's snapshots; remove those yourself once you have a
verified recovery copy.

### Failed database migrations

A Prisma `P3009` error means a previous migration did not finish.

> [!WARNING]
> Do not reset the database or repeatedly mark that migration as rolled back.
> Older shipped migrations were not transactional and may have left partial
> tables.

The updater resolves a `P3009` failure once and retries, but only if each
failed migration matches its recorded checksum and is a single additive
transaction.

To recover by hand, stop the server and the biometrics stream, and save a
database snapshot [as above](#restore-a-database-snapshot). Then run the
trusted helper, adjusting its path if Nightstand is no longer installed:

```bash
python3 /usr/local/lib/nightstand/live/scripts/sqlite-safety.py recoverable-migrations \
  /persistent/free-sleep-data/free-sleep.db \
  /home/dac/free-sleep/server/prisma/migrations
```

If it succeeds, run these as the `dac` user. Run the `resolve` line once per
printed name:

```bash
cd /home/dac/free-sleep/server
export DATABASE_URL=file:/persistent/free-sleep-data/free-sleep.db
npx prisma migrate resolve --rolled-back <name>
npx prisma migrate deploy
npx prisma generate
npx prisma migrate status
```

- Restart the server only once `migrate status` reports nothing pending.
- Do not use an older fork's `npm run migrate`, which may run Prisma's
  development workflow and reset the database.
- If the check refuses recovery, inspect the failed SQL and database
  together, or restore a compatible snapshot. A code rollback alone can't
  repair a partial migration.

## Recovery after a power loss

If power is lost while an update is swapping versions,
`free-sleep-recover-update.timer` schedules one recovery attempt 45 seconds
after boot. It acts only when the update left its marker,
`/persistent/free-sleep-data/update-swap.json`, and never restores database or
settings backups.

| What recovery finds | What it does |
| --- | --- |
| The new version passes its checks | Clears the marker |
| The live tree is missing or fails, or its database checks are missing, unfinished or failed | Restores the marked previous tree, and clears the marker only after that tree passes its health check |
| An unreadable marker, no previous tree, or a writer that will not stop | Needs [manual recovery](#recovery-options); the marker and available trees are kept |
| It runs out of time | Keeps the marker for manual recovery |

- **The marker.** An update writes it before moving the live tree. It stays
  until the new or restored version passes its health check.
- **The checks.** The version, temperature reading and server service must
  pass, and `/api/serverStatus` must report a healthy database with no
  unapplied migrations.
- **The restore** also applies the restored version's firewall and restarts
  the services.
- **Time limits.** The attempt doesn't hold up boot. It gets 60 seconds, plus
  at most 5 to kill remaining processes, and is not retried that boot.
- **Switching to upstream** is refused while a marker exists. A successful
  switch removes the recovery files.

On my Pod 5, recovery after a power cut before the tree move brought back the
previous install. A cut during the move itself is covered only by automated
tests ([details](../docs/TESTING.md#checks-on-my-pod-5)).

## Health check and watchdogs

| | Health check | Hardware watchdog | Network watchdog |
| --- | --- | --- | --- |
| **Acts when** | The running server fails three checks in a row | The system freezes | The network stays down |
| **Does** | Restarts the server | Restarts the Pod | Reconnects Wi-Fi, or restarts the Pod |
| **Runs on** | Every Pod | Pod 5 hubs that pass its checks | Pods where the stock MT7663 Wi-Fi driver is loaded |

The switch to upstream removes all three.

### Health check

`free-sleep-health.timer` runs `scripts/health_check.sh` every minute, from 5
minutes after boot. It leaves alone a server that is stopped, started less
than 2 minutes ago, or being replaced by an update, rollback or switch.

### Hardware watchdog

To turn it off, run
`bash /usr/local/lib/nightstand/live/scripts/setup_watchdog.sh --remove` as
root. It stays off through updates and reinstalls until the script is run
again without arguments. On some Pods it turns off only at the next restart.

- **When it is set up.** Install, update and the fork switch run
  `scripts/setup_watchdog.sh --auto` once they succeed; a deploy does not.
- **Which hubs.** Only a Pod 5: the `mtk-wdt` driver with a 31 second maximum
  (the MT8365 watchdog) and a hub revision from G43 up to, but not including,
  I00
  ([revisions reported so far](../docs/EIGHT_SLEEP_PROTOCOL.md#hardware-generation-detection)).
- **The trial.** It first tries systemd's 30 second runtime watchdog for 60
  seconds, so one that doesn't work resets the Pod once rather than at every
  boot. A failed trial isn't retried.
- **What I checked.** Setup, removal, persistence across a reboot and recovery
  from a deliberate freeze on one Pod 5 hub, not yet on others.

### Network watchdog

`free-sleep-network-watchdog.timer` runs `scripts/network_watchdog.sh` every
minute. `network_watchdog.sh --dry-run` prints what it would decide. Its state
is in `/persistent/free-sleep-data/network-watchdog`.

| Action | When | Limits |
| --- | --- | --- |
| Ask NetworkManager for one Wi-Fi reconnect | The network has been down for 3 minutes | Once per outage, at most 3 a day; skipped after a driver crash. Works with or without the hardware watchdog. |
| Restart the Pod with a normal reboot | The driver has crashed this boot and the network has been down for 5 minutes, or the network has been down for 20 minutes and Wi-Fi scans have failed throughout | At most once in 6 hours and three times in 24. Never while the hardware watchdog is off or in the first 10 minutes after boot. |

It does neither while an install, update, rollback, switch, reset or
biometrics install runs.

I checked the reconnect after a deliberate disconnect on my Pod 5, not after a
real outage. Whether a restart brings Wi-Fi back has not been confirmed.

## Standing state to remember

| What | Where |
| --- | --- |
| Live code | `/home/dac/free-sleep` |
| Previous deployment, until a later deploy or update replaces it | `/home/dac/free-sleep-prev` |
| Failed deployment | `/home/dac/free-sleep-failed` |
| Backups | `/persistent/free-sleep-backups/<timestamp>_v<version>/` |
| Database snapshots | `/persistent/free-sleep-database-backups/` |
| Nightstand's own logs | `/persistent/free-sleep-data/logs/` |

- **Watchdogs.** To see whether the hardware watchdog is on, run
  `systemctl show -p RuntimeWatchdogUSec`.
- **System log in memory.** With Settings > Features > Keep the system log in
  memory on, the systemd journal lives in RAM from the next restart, so
  `journalctl` shows nothing from earlier restarts made with the switch on.
  Nightstand's own logs are unaffected. To undo it, turn the switch off; on an older release without the switch, remove
  `/etc/systemd/journald.conf.d/10-nightstand-memory.conf` as root.
- **Raw sensor data in memory.** With Settings > Features > Keep raw sensor
  data in memory on, the firmware writes its RAW files to
  `/run/nightstand-raw`. To undo it, turn the switch off; on a release without
  the switch, run
  `bash /usr/local/lib/nightstand/raw-in-memory/raw_in_memory.sh disable` as
  root.

## Development deployment

Installing and deploying change more than the app: services, sudoers rules,
the firewall and, on a Pod 5, the hardware watchdog. Read
[what happens if an install fails](../INSTALLATION.md#what-happens-if-an-install-fails)
before installing.

Before you deploy:

1. Run the package tests, lint and typechecks, rebuild and commit
   `server/dist` and `server/public` when source changes
   ([CONTRIBUTING.md](../CONTRIBUTING.md#before-a-pull-request)), and verify
   the intended commit.
2. Read root scripts end to end before changing them.
3. Keep SSH access working: don't change SSH ports, users, firewall INPUT
   rules or `/opt/eight` as part of an application deployment. Record
   deliberate service and sudoers changes in the repository.
4. Wait until the bed is idle.

Then run these on your computer, from the repository root:

```bash
ops/deploy.sh --check
ops/deploy.sh
```

Afterwards, check the script's output, the running version and the controls
the change affects. A responding web page alone doesn't show complete
recovery.

What the script does:

- It saves a backup and replaces the application tree with committed `HEAD`.
- It refuses a dirty checkout, bundles older than the source, or a side that
  is on, unless `--force` is supplied. Even then it ships `HEAD`, never
  uncommitted files.
- It keeps root-owned copies of the pod scripts under
  `/usr/local/lib/nightstand` and applies pending database migrations.
- Once the health check passes it runs `scripts/setup_services.sh`, which
  installs the systemd units and sudoers rules. `ops/rollback.sh` leaves those
  as they are.

Deploy unpublished changes only this way, and never edit code live on the Pod.
The installer and the in-app updater replace a development build with a
published release.
[Hot reload](../server/README_SERVER.md#hot-reloading-on-the-pod) and
`scripts/deploy-dev.sh` lack the backup and rollback steps.

### What is backed up and checked

**Backups.** Deploys and updates keep the five newest, under
`/persistent/free-sleep-backups/<timestamp>_v<version>/`.

| Saved | By a deploy | By an update |
| --- | --- | --- |
| Application archive, without server `node_modules` | Yes | Yes |
| LowDB settings and schedules | Yes | Yes |
| Database | A plain copy of the SQLite file | A consistent snapshot, [kept separately](#restore-a-database-snapshot) |

**Free space.** The preflight adds up the shipped tree, the dependencies when
the lockfile changed, a Node version Volta must fetch, the backup, the
database and a 64 MB margin. It refuses when `/` or `/persistent` has less
free.

**Health check.** It requires HTTP 200 from `/api/deviceStatus`, the expected
version, a numeric left-side temperature and an active server service. A
failed migration also fails the deployment.

**If the check fails.** The previous application tree is restored and the
failed one is kept. The saved database is not restored automatically and
migrations are not reversed, so keep them additive.

**Installer lock.** Install, update, rollback and the switch to upstream share
one lock. The installer refuses a busy lock before changing anything, and
holds it through the health check (up to 30 checks, 3 seconds apart, 5-second
timeout each) and any restore.

## Network behavior

The app checks the release list on GitHub from your browser, following the
saved channel. The Pod's firewall doesn't block browser requests. See the
[remote-access guide](../docs/REMOTE_ACCESS.md) before changing Tailscale
setup.

### What the firewall allows

`scripts/block_internet_access.sh` sets the Pod's firewall:

| Traffic | Rule |
| --- | --- |
| Local network ranges (10/8, 172.16/12 and 192.168/16), loopback, mDNS | Allowed |
| Replies to connections the Pod opened | Allowed |
| Time sync, and DNS to the resolvers configured when the script last ran | Allowed |
| The firmware's upload port, 1337 | Refused with a TCP reset |
| Outbound UDP, DNS and HTTPS to any host, not just Tailscale's servers | Allowed only if `tailscaled` is active when the script runs, until it runs again |
| Everything else out | Refused, or dropped where the Pod can't install the refusing rules |

### During updates and rollbacks

- **While downloading.** The updater lets HTTPS and DNS out, and nothing else;
  IPv6 HTTPS is refused. A deploy opens the same window only while it
  downloads changed dependencies or a new Node version.
- **Closing the window.** The rules come out and the block script runs again
  however the updater ends, even if it was killed.
- **After an update.** The updater applies the installed version's firewall
  and checks its final blocking rule. If that rule can't be applied it rolls
  the update back. It also checks the port 1337 rule, except on a downgrade
  to a version without one; if only that rule is missing, it logs a warning
  and keeps the update.
- **After a rollback.** The restored version's rules apply, so a downgrade can
  bring back broader outbound access and older Pod 3 connection handling until
  the next update.
- **If you skipped step 19.** Rollback, the fork switch and the biometrics
  install apply the rules anyway; a first install does not.

### Downgrade limits

- Downgrades and rollbacks now keep the configured RAW retention when they
  install an older archive script, or stop before swapping if they can't.
- Moves from 3.3.x to 3.2.x made by older versions still revert to 36-hour
  retention and can delete older sensor archives.
- Older versions ignore features added later, including the presence auto-off
  switch.
