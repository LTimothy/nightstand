# Coming from free-sleep

A migration tool can switch a Pod to Nightstand without reinstalling from
scratch, and keeps a copy of what it replaces. It is for Pods that run
upstream [throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep),
[jmew/free-sleep](https://github.com/jmew/free-sleep) (which Nightstand is
forked from) or another free-sleep fork.

- **Switch:** [what changes](#what-changes) ·
  [before you start](#before-you-start) · [switching](#switching) ·
  [what the tool does](#what-the-tool-does)
- **Undo:** [going back](#going-back) ·
  [switching to upstream](#switching-to-upstream)

> [!WARNING]
> I haven't run this version of the tool on a Pod: its backup, automatic
> restore and failure checks have only been tested against simulated
> failures. Read the
> [recovery notes](../INSTALLATION.md#what-happens-if-an-install-fails) first.

The switch replaces application files and changes services and firewall rules.
A timer tries to restore your original application if the install hasn't
finished within 12 minutes. If that fails too, recovery needs SSH.

## What stays the same

- The install stays at `/home/dac/free-sleep`.
- The services are `free-sleep.service` and `free-sleep-stream.service`.
- Your data stays under `/persistent/free-sleep-data/`: the SQLite database,
  the lowdb JSON settings and schedules, and the logs.
- Your four-tap alarm action is kept. To change it, use Settings > Bed and
  sides > Tap gestures, or Cover buttons on a Pod 5 hub with a Pod 5 cover.

## What changes

- **Pod 3 and Pod 4:** temperature control and scheduling are expected to
  work, but I test only on my own Pod 5. Sleep tracking hasn't been tested on
  those models, which write sensor data in a different format. The tool asks
  you to acknowledge this, but it doesn't test compatibility.
- **Firewall:** the switch applies the
  [firewall rules](../INSTALLATION.md#19-add-firewall-rules-to-limit-internet-access),
  which block most internet access.
- **Reporting:** Nightstand sends no error reports or analytics.
- **Updates:** Settings > Software has Stable and Beta channels and a version
  picker. If your settings have no update channel yet, the switch saves the
  installed release's channel. A failed update tries to restore the previous
  application, not an earlier database or Eight Sleep's firmware.
- **Watchdogs:** once they succeed, the switch and later updates turn on the
  hardware watchdog on Pod 5 hubs that pass its checks, and the network
  watchdog where the stock Wi-Fi driver is loaded
  ([limits](../ops/ANTIBRICK.md#health-check-and-watchdogs)).

### Cron jobs and services from other forks

| Found | What the switch does | If the switch fails |
| --- | --- | --- |
| Legacy root cron jobs that open the firewall, their time sync script, and the ambient-light database writer | Removes them after a separate typed confirmation. Declining refuses the switch. | Restores the cron jobs and removed files, but leaves the ambient-light service disabled or stopped for you to review |
| Other unknown `free-sleep*` units | Stops them before the database checkpoint, and never enables or restarts them | Leaves them disabled or stopped for you to review |
| IPv6-disable settings in `/etc/sysctl.conf` | Reports them only | Not changed |

Copies of removed files stay in
`/persistent/nightstand-migrate-artifacts/backup.*`; the installer prints the
exact directory. Install and update only warn about the legacy cron jobs.

## Before you start

Switch while the bed is empty and no alarm is due: schedules and alarms pause
during the swap. If either side is on, the tool asks for a typed confirmation.

You need:

- **A Mac or Linux computer** with `curl`, `ssh`, `scp`, `tar` and `python3`,
  and more than 2 GB free on it for the backup copy.
- **SSH access** on port 8822 or 22, with the Pod's root password or an SSH
  key.
- **A current install that is running normally,** with its web app reachable
  from your computer. The tool stops if `free-sleep.service` isn't active.
- **Free space on the Pod,** on `/` and `/persistent`. The tool stops before
  changing anything if there isn't enough.
- **Outbound HTTPS from the Pod.** If you blocked internet access, unblock it
  first with `sh /home/dac/free-sleep/scripts/unblock_internet_access.sh`
  (every fork I know of has it). The switch turns the block back on.

## Switching

1. Download the tool and its four helper files into one folder, so you can
   read them first:
   ```bash
   for f in switch-to-this-fork.sh pod-installer.sh restore-original-fork.sh fork-artifacts.sh; do
     curl -fO "https://raw.githubusercontent.com/LTimothy/nightstand/main/scripts/migrate/$f"
   done
   curl -fO "https://raw.githubusercontent.com/LTimothy/nightstand/main/scripts/restore_helpers.sh"
   chmod +x switch-to-this-fork.sh
   ```
2. Run it with `--dry-run`, which reports what it would do without changing
   anything:
   ```bash
   ./switch-to-this-fork.sh --dry-run
   ```
   - It looks for the Pod at `eight-pod.local`, offers to scan your network,
     or takes the address with `--ip <address>`.
   - It asks for the root password. Leave it blank if you log in with a key.
   - The dry run skips the download and the database checks; the real run
     does them on the Pod before anything is swapped.
3. If the report looks right, run it again without `--dry-run`. It asks you
   to type `switch` before it changes anything, and asks separately before
   removing the
   [cron jobs and services](#cron-jobs-and-services-from-other-forks) above.
4. Keep your computer awake and the terminal open until the tool prints its
   result. Once the backup is on your computer, the install carries on even if
   you disconnect.
5. Try your usual controls. The tool checks that the server started, not
   heating or cooling.
6. Keep the backup it saved in the folder you ran it from for a few nights.

You don't need the numbered installation steps. For remote access, continue
with [Remote access with Tailscale](REMOTE_ACCESS.md).

## What the tool does

`switch-to-this-fork.sh` runs on your computer and works over SSH. In order,
it:

1. **Reports** what it found. With `--dry-run` it stops here.
2. **Asks** you to type `switch`, then offers to set the Pod's clock if it's
   off.
3. **Backs up** to `/persistent/free-sleep-backups/` on the Pod, and copies
   the archive to the folder you ran the tool from.
   - Included: the application code and installed server dependencies, the
     database, settings and schedules. Logs and raw sensor archives aren't
     backed up.
   - It checks that the database copy passes SQLite's integrity check, both
     archives read back, and their sizes match.
   - A separate SQLite snapshot goes in
     `/persistent/free-sleep-database-backups/`.
4. **Downloads and tests** the newest Nightstand release, which may be a beta.
   - It checks the published checksum when there is one, which catches a
     corrupted download but not a compromised GitHub account.
   - It checks your settings and schedules, and tries the database migrations
     on a copy. If anything can't carry over, it stops with your install and
     data untouched. Don't reset the database to get past this; open an issue
     with the tool's output instead.
5. **Swaps** in the new install and keeps your old one at
   `/home/dac/free-sleep-prev`. If your old server or its stream won't stop,
   the tool stops with them untouched.
6. **Checks** that the server answers with the expected version, and applies
   the firewall rules.

## Going back

| Go back to | How |
| --- | --- |
| Your previous install | [In the app](#to-your-previous-install), or [from the backup](#from-the-backup-on-your-computer) if the web app is down |
| An older Nightstand version | [Settings > Software](#to-an-older-nightstand-version) |
| Upstream free-sleep | [Settings > Software](#switching-to-upstream) |
| Eight Sleep's software | [Going back to the Eight Sleep app](../INSTALLATION.md#going-back-to-the-eight-sleep-app). On a Pod 5 there is no tested way back, and a reset may leave you unable to install again, so please don't reset one for now. |

Going back doesn't reinstall removed cron jobs or enable foreign units. Review
[their copies](#cron-jobs-and-services-from-other-forks) before restoring
them, since the cron jobs open the firewall.

### To your previous install

In Settings > Software > Recovery, use "Go back to v{version}" under Previous
installation.

- Installing any other Nightstand version replaces your old install there, and
  from then on you need the backup on your computer.
- Rolling back doesn't roll back the database.
- Pods switched with a tool older than 3.4.0 need one successful Nightstand
  update first, to add permissions and services that tool missed.

### From the backup on your computer

This works even with the web app down, as long as SSH works:

```bash
./switch-to-this-fork.sh --restore <backup-tarball> --ip <POD_IP>
```

- It checks the archive before stopping the app, keeps the replaced install
  at the path it prints, and refuses archives without `server/node_modules`.
- It restores code, not database rows or settings; for those, see
  [manual data recovery](../ops/ANTIBRICK.md#restore-a-database-snapshot).

### To an older Nightstand version

Pick it in Settings > Software. That version's firewall comes back too. Going
from 3.3.x to 3.2.x can cut raw recording retention to 36 hours.

### Switching to upstream

Settings > Software has "Switch to upstream free-sleep". It installs
throwaway31265/free-sleep, not jmew's or another fork, at the commit pinned in
`releases.json` (currently one from before upstream 3.0), not the newest. I
haven't run the full switch on hardware. To come back, run the migration tool
again (there's no button).

Before you switch:

- **Check you can reach the Pod locally.** Upstream accepts a Tailscale
  address only when `ALLOWED_ORIGIN` names it in the server's service file
  ([remote access](REMOTE_ACCESS.md#4-allow-the-tailscale-address-in-nightstand)).
  If you never set it, expect remote access to stop at the switch. If you
  did, upstream's installer, which its updater also runs, rewrites the
  service file and drops it.
- **Know what happens to your alarms.** Upstream runs one alarm per day, so
  the switch keeps the first enabled alarm per day and caps its duration at
  180 seconds. Extra and one-time alarms don't run upstream; the backup keeps
  the original settings.
- **Other settings:** the switch shows level temperatures in Fahrenheit, and
  maps base-control and set-temperature taps to alarm dismissal (with no
  action when there is no alarm).
- **If your browser can't load the release list,** the app still offers the
  switch, and the Pod looks up which upstream version to install. If the list
  changes while the dialog is open, you have to confirm again.

What is kept and removed:

- **Backed up first:** code and JSON settings under
  `/persistent/free-sleep-backups/<timestamp>_v<version>_prerevert-to-stock/`,
  and SQLite snapshots under `/persistent/free-sleep-database-backups/`.
- **Stays:** backups and `raw-archive/` (the switch log prints its size), the
  `/etc/hosts` block for Eight Sleep's update hosts and the USB update mask
  ([how to undo them](../INSTALLATION.md#what-installation-changes-on-the-pod)).
- **Removed:** Nightstand's own services, including the network watchdog, and
  its hardware watchdog setting (on some Pods the watchdog turns off at the
  next restart).

> [!WARNING]
> Upstream's first update can print a "reset, all data will be lost" message
> because its migration history differs. Do not follow that reset prompt. Your
> data can still be intact; check the migration status and use the
> [recovery steps](../ops/ANTIBRICK.md#failed-database-migrations) instead.

Copy the switch's snapshot from `/persistent/free-sleep-database-backups/` to
your computer before using either fork's reinstall or reset paths
([restoring one](../ops/ANTIBRICK.md#restore-a-database-snapshot)):

- jmew's installer removes SQLite WAL files (recent changes not yet written
  into the main database file), and both forks' database reset deletes them
  along with the database.
- As of October 2026, upstream's installer and updater save a copy of the
  database and write those changes into it first.

## Reporting problems

[Open an issue](https://github.com/LTimothy/nightstand/issues) as the
[README](../README.md#help-and-contributing) describes. If it also happens on
upstream free-sleep, consider reporting it there as well.
