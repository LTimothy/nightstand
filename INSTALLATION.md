# Installing Nightstand

This guide installs Nightstand from scratch: you open the Pod, connect a
serial cable to its board, get a root shell and run the installer (a Pod 3
with an SD card skips the cable). If your Pod already runs a free-sleep fork,
use [Coming from free-sleep](docs/COMING_FROM_FREE_SLEEP.md#switching)
instead; from here you only need
[step 20](#20-remote-access-with-tailscale-optional), for remote access.

> Steps 1 to 12 come from upstream free-sleep's install guide, and I followed
> upstream's version of them for my own first install on a Pod 5. I have only
> a Pod 5, so I haven't tried the Pod 3 and Pod 4 parts (the SD card method,
> the teardown and the firmware reset), and they may be out of date. Ask
> [upstream free-sleep](https://github.com/throwaway31265/free-sleep) about
> those. For Pod 5 questions, or anything from step 13 on,
> [open an issue here](https://github.com/LTimothy/nightstand/issues).

## Before you start

Nightstand is unofficial, so read [What to know first](#what-to-know-first). A
first install has no earlier Nightstand to fall back to: if it fails,
recovery needs the serial cable or SSH.

- Pod 3 with an SD card: get a root shell with the SD card method in
  [Compatibility](#compatibility), then join at
  [step 11](#11-disable-software-updates). You open the case to reach the
  card, but need no cable.
- Pod 3 without an SD card, Pod 4 or Pod 5: you open the Pod and connect a
  cable to its circuit board. Get the tools below, then start at
  [step 1](#1-access-the-circuit-board). There are no Pod 5 teardown or
  board photos here yet, so read step 1 before you open it.

Also read [Going back to the Eight Sleep app](#going-back-to-the-eight-sleep-app)
for your model. On a Pod 5 there is no tested way back.

## What to know first

Nightstand comes with no warranty (see the [disclaimer](DISCLAIMER.md)).

### Going back

- There is no tested way back to Eight Sleep's software on a Pod 5, and I'd
  ask you not to reset one for now. I haven't tried Eight Sleep's reset
  after an install on any model and haven't found anyone who has. After a
  reset the Pod updates its firmware, which can lock the bootloader, so you
  may not be able to install Nightstand again
  ([steps](#going-back-to-the-eight-sleep-app)).
- If the Pod stops booting, the serial cable gives you a root shell to
  repair it. That doesn't restore Eight Sleep's software, and neither does
  switching to free-sleep.
- The installer keeps a copy of each system file it changes
  ([how to put them back](#what-installation-changes-on-the-pod)).
  Undoing them hasn't been tried on a Pod 5.

### What you give up

- A first install means opening the Pod's case, which Eight Sleep doesn't
  support. It may affect your warranty and
  conflict with Eight Sleep's terms, so read both before you start.
- While Nightstand is installed, the Eight Sleep app, its membership
  features and firmware updates don't work on this Pod. Your account and
  membership continue until you change them with Eight Sleep. Some
  memberships include warranty coverage, so check yours first.

### What to expect

- The web app has no login. Any device that can reach the Pod can control
  it, read its sleep data, and install, roll back or replace its software.
  Keep the Pod on a trusted network and do not expose it to the internet.
- Alarms are vibration only, and ring only while Nightstand is running and,
  unless you change a setting, the side is on. The app shows an alarm that
  couldn't ring as missed, but away mode and a paused schedule skip alarms
  without a notice. Keep another alarm until you trust your setup
  ([alarm rules](docs/FEATURES.md#alarms)).
- Eight Sleep's firmware still runs underneath and can upload raw sensor
  recordings to Eight Sleep unless the firewall rules are on
  ([installation step 19](#19-add-firewall-rules-to-limit-internet-access)).
- If Nightstand stops, the Pod keeps each side at its last temperature and
  turns it off by itself: a few minutes after the scheduled off time
  ([about 15 with "When I get up"](docs/FEATURES.md#smart-schedule)), or
  after 12 hours for a side turned on by hand. Alarms and temperature
  changes stop until Nightstand is back.
- Nightstand restarts itself if it stops answering. On some Pod 5 hubs the
  installer also sets a watchdog that restarts the Pod after a freeze
  ([which hubs and how](ops/ANTIBRICK.md#health-check-and-watchdogs)).

### What happens if an install fails?

Updates and switches from another free-sleep fork keep backups and try to
restore the previous version when startup fails
([details and limits](ops/ANTIBRICK.md#what-is-backed-up-and-checked)). If
the app doesn't load afterwards, recovery needs SSH
([step 18](#18-add-an-ssh-config)) or the serial cable, and
so does a failed first install.
[The testing guide](docs/TESTING.md#hardware-checks) lists what was checked
on my Pod 5 and what wasn't.

## Compatibility

- Pod 1 and Pod 2: not compatible.
- Pod 3 with an SD card: supported by upstream free-sleep. The SD card method
  needs a Linux computer. Get root with blopker's
  [ZeroSleep guide](https://blopker.com/writing/04-zerosleep-1/) or
  Pixel-Meister's [SD card script](https://github.com/Pixel-Meister/freesleep_script/blob/main/modify_eight_sleep.sh).
  Once you can SSH in as root, do [step 11](#11-disable-software-updates)
  right away, skip step 12 (the Pod is already on your network) and
  continue from step 13.
  Some prebuilt free-sleep SD images contain shared root and rewt passwords
  and an EyePhone Wi-Fi profile that auto-joins a hotspot with a shared key,
  as reported in [GoogleBot42's podd research](https://github.com/GoogleBot42/podd/blob/main/docs/research/connectivity-and-diff.md).
  If you used a prebuilt image, set your own passwords with `passwd root`
  and `passwd rewt`, as in [step 7](#7-set-the-root-and-rewt-passwords).
  The installer checks for both and asks before each change (a
  non-interactive run only warns). It matches the Wi-Fi profile by name, so a
  profile of your own called EyePhone can match too; review it before you let
  it be removed. Set up your own Wi-Fi before removing EyePhone, and keep your
  SSH session open. To run the check later, run
  `bash /usr/local/lib/nightstand/live/scripts/check_image_credentials.sh` as
  root.
- Pod 3 without an SD card (FCC ID 2AYXT61100001, printed on the back of the
  Pod where the water tubes plug in) and Pod 4: supported by upstream
  free-sleep.
- Owners have reported running Nightstand on a Pod 3 and a Pod 4
  ([reports](docs/TESTING.md#reports-from-other-owners)); I haven't tested
  either.
- Pod 5: the model I use and test on.
- Pod 6: unknown.

> [!CAUTION]
> Pods on newer firmware can have a locked bootloader that blocks installation
> at step 4. Reports so far are from Pod 5, but a firmware update could bring it
> to any model. Units kept offline before the update are not affected.
> See [issue #6](https://github.com/LTimothy/nightstand/issues/6) for the
> current state.

## Tools required

These are for the cable method only. The cable connects your computer to the
board's serial console (UART), which lets you stop the boot and get a root
shell.

- [TC2070-IDC ($50)](https://www.tag-connect.com/product/tc2070-idc): a
  Tag-Connect cable whose spring pins press onto pads on the board, so there's
  nothing to solder. If you'd rather solder, attach the three required wires
  to the JTAG header instead.
- [FTDI FT232RL ($13)](https://www.amazon.com/gp/product/B07TXVRQ7V/): a
  USB-to-serial adapter.
- [Dupont wires ($7)](https://www.amazon.com/Elegoo-EL-CP-004-Multicolored-Breadboard-arduino/dp/B01EV70C78):
  jumper wires to connect the cable to the adapter.

You'll also need an SSH key pair on your computer for
[step 18](#18-add-an-ssh-config); `ssh-keygen` creates one. These steps are
written for Mac and Linux; on Windows you'll need to adapt them.

## Installation steps

Steps 1 to 4 are physical setup or commands on your computer. From step 5,
commands run on the Pod, first through the serial console and later over SSH.

### 1. Access the circuit board

1. Pod 5 only: set up your Pod with the Eight Sleep app first, then continue.
   A new hub can be on factory firmware that doesn't heat or cool
   ([issue #19](https://github.com/LTimothy/nightstand/issues/19)). Setup can
   also update the firmware, and some Pod 5 units on newer firmware have a
   locked bootloader (see [Compatibility](#compatibility)).
2. Unplug the Pod, then follow the teardown steps for your model:
   - [Pod 3](docs/pod_3_teardown)
   - [Pod 4](docs/pod_4_teardown) ([written instructions](docs/pod_4_teardown/instructions.md))
   - Pod 5: no teardown or board photos here yet. If you're unsure how to
     open it or where the cable goes,
     [open an issue](https://github.com/LTimothy/nightstand/issues) before you
     start. Photos from yours would be welcome in a pull request.

### 2. Connect to the device

1. Keep the Pod unplugged from power and from the mattress cover.
2. Set the FTDI adapter's voltage jumper to 3.3V before connecting anything
   ([photo](docs/jtag/4_module_connection.png)). The board's serial pins run
   at 3.3V, and the 5V setting can damage them. Then connect the Tag-Connect
   cable to the adapter with Dupont wires, following the images in
   [docs/jtag/](docs/jtag/).
3. Connect the Tag-Connect cable to the circuit board:
   - [Pod 3](docs/pod_3_teardown/7_pod_3_board_connection.jpeg)
   - [Pod 4](docs/pod_4_teardown/2_circuit_board.png)
   - Pod 5: no photo yet. Don't guess at the pads (see step 1).
4. Plug the FTDI adapter into your computer.

### 3. Get minicom ready on your computer

minicom is a terminal program for serial devices. Install it with
`brew install minicom` (Mac) or `sudo apt install minicom` (Debian/Ubuntu).

To find the adapter's device name, run `ls /dev/tty*`, unplug the adapter,
run it again, then plug it back in. The entry that disappeared is the
adapter: on a Mac something like `/dev/tty.usbserial-B0010NHK`, on Linux
usually `/dev/ttyUSB0`. Put your device's name in this command (the baud
rate is 921600):

```bash
minicom -b 921600 -o -D /dev/tty.usbserial-B0010NHK
```

minicom should open to a screen like this one (taken on a Mac). If it can't
open the device, check the name again.

![minicom](docs/installation/0_minicom.png)

### 4. Plug the power into the Pod

> [!CAUTION]
> Pods on newer firmware may not show `Hit any key to stop autoboot` and boot
> straight through. If yours does, **stop here**. There is no software
> workaround yet. See [issue #6](https://github.com/LTimothy/nightstand/issues/6)
> for the current state.

Plug in the Pod's power and watch minicom. When `Hit any key to stop autoboot`
appears, press a key (Ctrl+C works). If you miss it and the Pod keeps booting,
unplug the power and try again.

![Interrupt](docs/installation/1_interrupt.png)

If the Pod's output appears but your key presses do nothing, minicom's
hardware flow control is a common cause. Press Ctrl+A, then O, open "Serial
port setup", and set Hardware Flow Control to No.

If it worked, you'll see this prompt:

![Interrupt success](docs/installation/2_shell.png)

### 5. Modify the boot environment

These commands tell the Pod to boot once into a root shell. The change isn't
saved, so the reboot in step 9 goes back to a normal boot.

First check which slot the Pod boots from. Type this at the bootloader prompt:

```text
printenv current_slot
```

If it prints `current_slot=a`, type these two lines:

```text
setenv bootargs "root=PARTLABEL=rootfs_a rootwait init=/bin/bash"
run bootcmd
```

If it prints anything else, stop, and don't substitute another partition
name. On a Pod 3 or Pod 4, reset the firmware (see
[Going back to the Eight Sleep app](#going-back-to-the-eight-sleep-app)) and
start again; if it still isn't `a`, open an issue. On a Pod 5, which has no
tested firmware reset yet, open an issue without going further.

### 6. Mount the file system

You're now in a minimal root shell with nothing mounted. These commands mount
the system folders and make the root file system writable, so type carefully
from here on.

```bash
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
mount -t tmpfs tmpfs /run
mount -o remount,rw /
```

### 7. Set the root and rewt passwords

The Pod has two accounts with full access, root and rewt. Set a password on
each; you'll log in as root in step 10. Keep a record of the password: without
it or an SSH key, the only way back in is the cable. Eight Sleep set rewt's
current password when the image was built, so do change it; the installer
warns if it is still the original.

```bash
passwd root
passwd rewt
```

### 8. Sync the file changes

This writes your changes to disk before the reboot.

```bash
sync
```

### 9. Reboot

Do not interrupt this boot or press any keys in minicom until the login
prompt appears.

```bash
reboot -f
```

### 10. Log in as root with the password you set

On Pod 4 and Pod 5 the prompt looks slightly different from this screenshot.

![Login](docs/installation/3_login.png)

### 11. Disable software updates

Do this as soon as you're logged in, whichever way you got in. Until you do,
the Pod can update its firmware on its own and lock you out.

These commands stop Eight Sleep's update and telemetry services, keep them
from starting at boot, and mask them so nothing else can start them. Not
every Pod has all of these services, so errors saying a unit isn't loaded or
doesn't exist are expected.

```bash
# First save which of these are enabled, so they can be restored later
[ -e /persistent/nightstand-stock/unit-states.txt ] || { mkdir -p /persistent/nightstand-stock && for unit in swupdate-progress swupdate defibrillator eight-kernel telegraf vector frankenfirmware dac swupdate.socket; do echo "$unit $(systemctl is-enabled $unit 2>/dev/null || echo unknown)"; done > /persistent/nightstand-stock/unit-states.txt; }
systemctl disable --now swupdate-progress swupdate defibrillator eight-kernel telegraf vector frankenfirmware dac swupdate.socket
systemctl mask swupdate-progress swupdate defibrillator eight-kernel telegraf vector frankenfirmware dac swupdate.socket swupdate-usb@
```

On a Pod 5 these masks do not stop every update path; the firewall script
in step 19 adds more guards, described in
[Keeping Eight Sleep updates out](#keeping-eight-sleep-updates-out).

### 12. Set up internet access

This connects the Pod to your Wi-Fi. Pod 3 with an SD card: skip this step.

First check whether the Pod is already online, which it is if it was set up in
the Eight Sleep app:

```bash
nmcli -t -f NAME,DEVICE connection show --active
```

If that lists a connection on `wlan0`, skip the rest of this step. Adding a
second profile to a Pod that is already connected has left it off Wi-Fi after
a reboot.

Otherwise, replace `WIFI_NAME` (it appears twice) and `PASSWORD` with your
network's name and password. Use your regular network, not a guest network;
upstream's guide advises against one without giving a reason. The Pod needs
internet access for the next step, and step 19 limits it afterward. The later
steps assume the Pod, your computer and your phone share a normal home
network.

```bash
nmcli connection add type wifi con-name "WIFI_NAME" ifname wlan0 ssid "WIFI_NAME" wifi-sec.key-mgmt wpa-psk wifi-sec.psk "PASSWORD" ipv4.method auto ipv6.method auto
nmcli connection reload
```

Optional: to stop the blinking blue "waiting to be set up" light, copy the
Wi-Fi profiles, then change the ID of the profile you just added and reload.
Change only that one: giving every profile the same ID can keep the Pod off
Wi-Fi after a reboot.

```bash
cp -a /persistent/system-connections /persistent/system-connections.stock
sed -i 's/uuid=.*/uuid=700a7a76-2105-4f46-b1b4-c9f3c791c440/' "/persistent/system-connections/WIFI_NAME.nmconnection"
nmcli connection reload
```

If you changed the ID and the Pod does not rejoin Wi-Fi after a reboot, put the
copied profiles back over the serial console and reboot:

```bash
rm -rf /persistent/system-connections && cp -a /persistent/system-connections.stock /persistent/system-connections && reboot
```

### 13. Install the Nightstand server

Download the installer so you can read it first, then run it:

```bash
curl -fsSL https://raw.githubusercontent.com/LTimothy/nightstand/main/scripts/install.sh -o /tmp/nightstand-install.sh
bash /tmp/nightstand-install.sh
```

It prints your dac.sock path, then `Installation complete!`. Read any
warnings above that line, and if the path doesn't end in `dac.sock`, open an
issue before going further. On a Pod 5, the prompt takes about another minute
to come back while it tries the watchdog (below).

If something goes wrong:

- A certificate error: check the Pod's clock with `date`. A clock that is far
  off breaks HTTPS.
- "older than this installer supports": run the command again with
  `NIGHTSTAND_CHANNEL=beta` in front of it. That also changes the saved
  channel to beta.

The installer downloads the newest Nightstand release, which may be a beta,
checks it against its published checksum when one exists, installs it, and
sets Nightstand to start on boot. It saves the release's channel as the
Pod's update channel, which later updates and reinstalls follow; to follow
stable releases, choose Stable in Settings > Software. Nightstand is also
restarted if it stops answering for 3 minutes, except during an install,
reset, update, rollback or fork switch. Nightstand keeps free-sleep's folder
and service names, so you'll see `free-sleep` in paths and commands.

The checksum catches a corrupted download. On a first install the checksum
comes from the same download, so it can't catch a swapped one, and no check
catches a compromised GitHub account. Updates are covered under
[`fs-update`](#nightstand-shortcuts).

Run over an existing install, the installer keeps that install as the
rollback copy and checks the new server for up to about 4 minutes. Until
that check passes, a failure or interruption puts the previous install back,
unless Nightstand or the stream won't stop, which needs manual recovery. It
refuses to run while another install, reset, update, rollback or fork switch
is in progress.

After a power loss during an update swap, Nightstand makes one recovery
attempt 45 seconds after boot; a timeout or failed restore needs manual
recovery ([details and limits](ops/ANTIBRICK.md#what-is-backed-up-and-checked)).

On some Pod 5 hubs the installer then turns on the hardware watchdog, which
restarts the Pod about 30 seconds after a freeze. Trying it can restart the
Pod once. With it on, a network watchdog can also restart the Pod after a
long Wi-Fi outage. Other models get no restarts. I checked the hardware
watchdog on one Pod 5 hub, not yet on others, and whether a restart brings
Wi-Fi back isn't confirmed yet. To turn the watchdog off, run
`bash /usr/local/lib/nightstand/live/scripts/setup_watchdog.sh --remove`
([which hubs, how and how often](ops/ANTIBRICK.md#health-check-and-watchdogs)).

### 14. Get your Pod's IP address

```bash
nmcli -g ip4.address device show wlan0
```

It prints something like this. The Pod's IP address is the part before `/24`.

```text
192.168.1.50/24
```

### 15. Open the Nightstand web app

From a phone or computer on the same Wi-Fi network as the Pod, open the Pod's
IP address on port 3000. With the example address above, that's
`http://192.168.1.50:3000/`.

The web app has no login: any device that can reach the Pod can control it,
read its sleep data and change its software
([details](#what-to-expect)). Use a trusted local network, do not
port-forward it to the public internet, and restrict access if you set up
Tailscale.

Besides the IP address and `eight-pod.local`, the app's origin check accepts
bare hostnames and names ending in `.lan`, `.home.arpa` or `.internal`. A
Tailscale MagicDNS name ending in `.ts.net` is accepted when it matches the
hostname used to reach the Pod.

Set your time zone under Settings > Bed and sides before using schedules. The
app looks dimmed until the Pod is connected to the mattress cover; that is
expected.

![Web App](docs/installation/4_web_app.png)

### 16. Save the web app to your home screen

- iPhone and iPad: open the app in Safari, tap the share icon, then "Add to
  Home Screen".
- Android: open the app in Chrome, tap the three-dot menu, then "Add to Home
  screen" (sometimes shown as "Install app").

### 17. Check that Nightstand starts on boot

1. Unplug the Pod's power and plug it back in.
2. Wait up to about four minutes, then open the app from another device.
3. If it loads (dimmed until the cover is connected, as in step 15),
   Nightstand starts on boot. That shows only that the server answered;
   heating and cooling are checked in
   [Before you close the Pod](#before-you-close-the-pod).
4. Log in again in minicom as in step 10 (Pod 3 with an SD card: over SSH).

### 18. Add an SSH config

This lets you reach the Pod over the network instead of the cable. The script:

- replaces the Pod's SSH server and client configuration, with SSH on port
  8822 and password login for root still allowed;
- deletes the existing keys in `/etc/ssh/authorized_keys`;
- asks you to paste one public key, which it saves in
  `/home/root/ssh/authorized_keys`. Paste the contents of the file ending in
  `.pub` (such as `~/.ssh/id_ed25519.pub`), never the one without it.

```bash
sh /usr/local/lib/nightstand/live/scripts/setup_ssh.sh
```

Afterward, connect with `ssh root@<POD_IP> -p 8822`. If you're running this
over SSH rather than the cable (Pod 3 with an SD card), the port or key you
used to get in may stop working, so keep your current session open until a
new connection on port 8822 works.

### 19. Add firewall rules to limit internet access

Without these rules, Eight Sleep's firmware can reach the internet and upload
its raw sensor recordings. With them, most internet access is blocked. Time
sync still works, and name lookups go only to the resolvers your network had
set when the script ran (it prints them; rerun it after moving the Pod to
another network). HTTPS and UDP to any server stay open while Tailscale runs.
The script also blocks Eight Sleep's update hosts; see
[Keeping Eight Sleep updates out](#keeping-eight-sleep-updates-out).

Local access keeps working: the rules allow the private ranges and the
network the Pod is on when the script runs. After moving the Pod to a network
outside `10.`, `192.168.` and `172.16.` through `172.31.`, rerun the script;
until then the new network is cut off and the old one stays allowed.

Run this on the Pod:

```bash
sh /usr/local/lib/nightstand/live/scripts/block_internet_access.sh
```

To undo the rules:

```bash
sh /usr/local/lib/nightstand/live/scripts/unblock_internet_access.sh
```

Undoing them lasts until the next reboot, when the saved rules load again, or
until the next update, rollback, fork switch or Biometrics install, which
apply the rules again. Nightstand has no setting to keep them off.

Updates open only HTTPS and name lookups while they download, then apply
these rules even if you skipped this step. The Biometrics install lifts the
rules only while it downloads. If you start or stop Tailscale later, run the
block script again
([details](docs/REMOTE_ACCESS.md#5-turn-the-firewall-back-on)).

### 20. Remote access with Tailscale (optional)

[Remote access with Tailscale](docs/REMOTE_ACCESS.md) covers installing
Tailscale on the Pod, HTTPS, and limiting who can reach it. Start Tailscale
before you rerun the step 19 script.

## Before you close the Pod

Pod 3 with an SD card: skip steps 2 and 3.

1. From your computer, check that `ssh root@<POD_IP> -p 8822` works and the
   web app loads. If either fails, fix it while the cable is still connected.
2. Unplug the power, then disconnect the Tag-Connect cable.
3. Put the case back together (Pod 4:
   [putting it back together](docs/pod_4_teardown/instructions.md#putting-it-back-together)).
4. Connect the Pod to the cover as you normally would, with nobody on the bed.
5. In the web app, set one side to the highest temperature and the other to
   the lowest.
6. Check that the temperature actually changes, by hand or with a thermometer,
   then turn both sides off.
7. If it doesn't, open an issue with your Pod model, Nightstand version and
   what you saw. Output of [`fs-debug`](#nightstand-shortcuts) can help.
   On a Pod 5 where neither side heats or cools, also include the output of:

   ```bash
   journalctl -u frank -b --no-pager | grep -E 'fdc1004|temps 0.00|current frozen FW version'
   ```

   `[fdc1004] failed to write config` with temps stuck at `0.00` has been
   reported on newer hubs running controller firmware 1.4.19. My Pod 5 runs
   1.4.19 normally and never logs the fdc1004 line, and `[i2c2] probe: failure`
   and a `locked (temp_invalid)` line at startup are normal on it.

That's the install. Biometrics (sleep tracking) is off by default; the
[Biometrics](biometrics/BIOMETRICS.md#turning-it-on) covers turning it on.

## Keeping Eight Sleep updates out

Step 11 masks the update services, but on a Pod 5 Eight Sleep's
`/opt/eight/bin/swupdate.sh` runs the updater directly, which masks do not
stop. The firewall script (`block_internet_access.sh`) adds two more guards.
You run it in step 19, and it runs again with every update, rollback,
restore and fork switch, so an existing install gets these with its next
update. On a Pod 5 the hosts file is kept across restarts.

- Adds a block between `# nightstand-block-start` and `# nightstand-block-end`
  in `/etc/hosts` that points `update-api.8slp.net`,
  `raw-api-upload.8slp.net`, `device-api.8slp.net`, `device-api-ws.8slp.net`
  and `remote-connectivity-api.8slp.net` at `0.0.0.0` and `::`.
- Masks `swupdate-usb@.service`, so a USB drive cannot start an update.

Eight Sleep's cloud agent (capybara) keeps running, because on a Pod 5
Eight Sleep's own `/opt/eight/bin/frank.sh` waits for it before starting the
firmware. The firewall and the hosts block refuse its connections. With
Tailscale running, the firewall opens HTTPS to any host (see
[remote access](docs/REMOTE_ACCESS.md#5-turn-the-firewall-back-on)), and the
hosts block still points the hosts above at `0.0.0.0`.

### Boot rescue and the other boot slot

A stock update can also change the boot setting that lets you rescue a Pod
over the serial cable. Check it over SSH as root:

```bash
fw_printenv bootdelay
```

A value of -2 or below skips the startup pause, and serial rescue will not
work. Restore it with:

```bash
fw_setenv bootdelay 2
```

System status shows this as a Boot rescue row, read about once an hour. It
also warns when the boot settings list a different slot for the next restart,
which can mean a stock update is waiting. If you see that, do not restart or
unplug the Pod, and open an issue on GitHub. None of this helps a Pod that was
already locked before Nightstand was installed.

The hub keeps a second copy of its system, the other boot slot, which stays
stock: online, with Eight Sleep updates on, and with no way for you to log in
over SSH. The install and every update mark the running slot good, and Boot
rescue says whether it is, so the hub should not start the other slot on its
own. For a way back in if it ever does, turn on Settings > Features >
Rescue > SSH access to the other boot slot (optional; it shows only when the
other slot has what it needs), or run this once as root over SSH:

```bash
bash /usr/local/lib/nightstand/live/scripts/boot_slot.sh other-access
```

It copies your SSH keys there so you can log in as `rewt` on port 8822, gives
`rewt` the same password as on this slot so `sudo` works, switches off that
slot's updater so it cannot overwrite Nightstand, and gives it a firewall that
keeps it on your home network but off the internet. It changes nothing else
there. It first checks that the other slot has the stock firewall service,
updater, SSH setup and sudo rule it relies on, and changes nothing if one is
different; this was checked on a Pod 5. It saves the files it changes first;
`other-undo` puts them back and `other-status` shows the state. With the
switch on, Nightstand prepares the slot again when it starts; turn the switch
off to undo.

On that slot: if your Wi-Fi was set up by the Eight Sleep app, the system
restarts itself every few minutes while it has no internet, and SSH still
works between restarts. It makes new SSH host keys the first time it starts,
so your SSH client will warn that the host key changed. Once logged in there
as `rewt`, run `sudo fw_setenv current_slot <letter>` and then
`sudo fw_setenv boot_<letter>_success 1`, where `<letter>` is the slot
Nightstand is on (`a` or `b`, not the one you are logged in to), and reboot to
bring Nightstand back. The second command marks that slot good, so the Pod
does not fall back to the other slot again.

## Going back to the Eight Sleep app

These are upstream's steps for returning to the Eight Sleep app. I haven't
tried them after a Nightstand install on any model. Going back to an earlier
Nightstand release or to upstream free-sleep is covered in
[Coming from free-sleep](docs/COMING_FROM_FREE_SLEEP.md#going-back).

First copy any data you want to keep to your computer, for example with
`scp -r -P 8822 root@<POD_IP>:/persistent/free-sleep-data ./pod-data`.
I haven't run this exact command against a Pod.

1. If the Pod is still on your Eight Sleep account, open the app, manage the
   Pod and remove it from your account.
2. Reset the firmware:
   - [Pod 3](docs/pod_3_teardown/6_firmware_reset.jpeg)
   - [Pod 4](docs/pod_4_teardown/3_reset_firmware.png)
   - Pod 5: please don't reset for now, for the reasons below.
3. Set up the Pod as a new Pod in the app. It may then update its firmware on
   its own. That is expected.

On a Pod 5, Eight Sleep's support page gives the same reset as for Pod 2
through Pod 4: hold the small button on the back of the hub while you plug it
in, release when the light blinks green, and wait for blue. I haven't tried it
after an install and haven't found anyone who has. Once it is set up in the
app again, the Pod updates its firmware, and some Pod 5 units on newer
firmware have a locked bootloader
([issue #6](https://github.com/LTimothy/nightstand/issues/6)), so you may not
be able to install Nightstand again. If the Pod stops booting, the serial
cable is the only known way back in.

On any model, do not try to go back by re-enabling the services step 11 turned
off: that lets the Pod update its firmware, which can remove the root access
you set up, and I haven't tried it.
[What installation changes on the Pod](#what-installation-changes-on-the-pod)
lists each change and how to undo it.

## What installation changes on the Pod

Nightstand never replaces Eight Sleep's programs. It changes the system
settings below, and since 3.6.0 it saves each one the first time it changes
it, in /persistent/nightstand-stock/. Check `recorded.txt` before restoring:
it says whether each copy is the original or was taken after Nightstand had
already changed it. A copy marked `after-nightstand` does not bring back
Eight Sleep's settings.

One optional switch, Settings > Features > Keep raw sensor data in memory,
changes how Eight Sleep's firmware starts: from a copy of its own start script
that works in a memory folder instead of /persistent. The firmware program
itself is not changed. It has been tested on Pod 5 only. It keeps its copy and
settings in /usr/local/lib/nightstand/raw-in-memory, which turning it off
removes. [Features](docs/FEATURES.md#storage) says when it turns itself off,
and the table below how to undo it.

A saved item can be a marker: `NAME.absent` means the file did not exist,
and `NAME.link` records a symlink whose target was missing. A symlink with
a readable target is saved as a copy of that target. To restore a file,
copy it back if there is a copy, remove the replacement if there is an
`.absent` marker, or recreate the symlink to the target in `.link`.

| Change | Made by | Original saved as | How to undo |
| --- | --- | --- | --- |
| Eight Sleep's update and cloud services disabled and masked | step 11 | `unit-states.txt` | `systemctl unmask` and `systemctl enable` each unit listed as enabled there. Doing this lets the Pod update its firmware, which can remove root access. |
| SSH server config, client config, keys and service replaced | step 18 (`setup_ssh.sh`) | `sshd_config`, `ssh_config`, `authorized_keys`, `sshd.service` | Restore the first three under /etc/ssh/ and `sshd.service` under /etc/systemd/system/ as described above, run `systemctl daemon-reload` and restart sshd. Step 18 removed /etc/ssh/authorized_keys and put your key in /home/root/ssh/authorized_keys. Keep a working SSH session open while you do. |
| Firewall rules replaced | step 19 (`block_internet_access.sh`) | `iptables.rules` and `ip6tables.rules` are live snapshots from `iptables-save` and `ip6tables-save`; `*.rules.file` saves the rules files from /etc/iptables/ | Use `iptables-restore` and `ip6tables-restore` with the live snapshots. Restore the rules files under /etc/iptables/ from `*.rules.file` or their markers as described above. |
| Eight Sleep's update hosts blocked in /etc/hosts | step 19 (`block_internet_access.sh`) | none | Delete the lines between `# nightstand-block-start` and `# nightstand-block-end` in /etc/hosts, markers included. |
| USB update unit masked | step 11 and step 19 | none | `systemctl unmask swupdate-usb@.service`. Doing this lets the Pod install updates from a USB drive. |
| Time sync servers changed | step 19 | `timesyncd.conf` | Restore it under /etc/systemd/ as described above and restart systemd-timesyncd. |
| Wi-Fi profile UUIDs rewritten | step 12 | `/persistent/system-connections.stock/` (only if you made the copy in step 12) | Copy the files back to /persistent/system-connections/ and restart NetworkManager. |
| Hardware watchdog enabled where the script's Pod 5 checks pass | step 13 (`setup_watchdog.sh`) | not needed | Before removing /home/dac/free-sleep, run `bash /usr/local/lib/nightstand/live/scripts/setup_watchdog.sh --remove` as root. It removes /etc/systemd/system.conf.d/10-nightstand-watchdog.conf and the trial copy under /run/systemd/system.conf.d/, and leaves a note so later installs and updates keep it off. If the kernel cannot stop the running watchdog, or systemd cannot reload the setting, it turns off only after a restart. |
| System log kept in memory, only if Settings > Features > Keep the system log in memory is on | the switch (`journal_storage.sh`) | `journald-10-nightstand-memory.conf.absent` | Turn the switch off; if Nightstand is no longer running, run `bash /usr/local/lib/nightstand/live/scripts/journal_storage.sh disk` as root. That removes /etc/systemd/journald.conf.d/10-nightstand-memory.conf; the log goes back on flash at the next restart. Old log files left on flash are removed once the log is in memory and cannot be restored; the folders are kept. |
| `/persistent` commits every 60 s, only if Settings > Features > Write flash less often is on; a power cut can lose up to the last minute of sensor recordings and logs | the switch (`flash_commit.sh`) | none (nothing is saved; a restart of the Pod goes back to the stock 5 s until the server starts) | Turn the switch off. Installing or rolling back to a release without the switch, switching to upstream free-sleep, or restoring another fork puts 5 s back; otherwise restart the Pod or run `bash /usr/local/lib/nightstand/live/scripts/flash_commit.sh default` as root. |
| Eight Sleep's firmware starts in a memory folder, only if Settings > Features > Keep raw sensor data in memory is on; about the last 30 minutes of raw recordings stay in memory and a power cut or restart loses them | the switch (`raw_in_memory.sh`) | `frank-20-nightstand-raw-in-memory.conf.absent` | Turn the switch off; if Nightstand is no longer running, run `bash /usr/local/lib/nightstand/raw-in-memory/raw_in_memory.sh disable` as root. That removes /etc/systemd/system/frank.service.d/20-nightstand-raw-in-memory.conf, stops the firmware, copies back to /persistent any file it replaced in the memory folder, starts it the usual way (heating and cooling stop briefly) and copies the recordings still in memory into /persistent/free-sleep-data/raw-archive, or into /persistent when that copy cannot run. If any recording cannot be copied, it leaves the memory folder (/run/nightstand-raw) in place, and the next restart, including the daily one, loses what is in it; copy them out first. Installing or rolling back to a release without the switch, switching to upstream free-sleep, or restoring another fork does the same. A restart of the Pod alone does not turn it off. |
| The other boot slot prepared for SSH (your keys, the `rewt` password, its updater off, a firewall), only if Settings > Features > SSH access to the other boot slot is on or you ran `boot_slot.sh other-access` | the switch or the command | `/persistent/nightstand-other-slot/` | Turn the switch off. If you ran the command instead, run `bash /usr/local/lib/nightstand/live/scripts/boot_slot.sh other-undo` as root. |
| Nightstand's services, timers, sudoers rules and memory limits added | step 13 | not needed | Stop and disable Nightstand's services and timers before removing the free-sleep units and their drop-ins under /etc/systemd/system/, /etc/sudoers.d/dac and /home/dac/free-sleep. Run `systemctl daemon-reload` after removing the units. |

On Pod 5, undoing all of this has not been tried, and there is no checked
firmware reset, so treat these steps as information, not a tested way back.

Coming from another fork: legacy cron jobs, services and settings are
handled as described in
[Coming from free-sleep](docs/COMING_FROM_FREE_SLEEP.md#what-changes).

## What Nightstand sends to the internet

- Nightstand has no error reporting or analytics. The app fetches only the
  release list and changelog from GitHub
  ([a browser test](app/e2e/privacy.spec.ts) on the demo build checks this).
- Installs and updates download from GitHub and npm, Node through Volta and,
  for Biometrics, Python packages from PyPI. The installer also reads the
  time from google.com.
- With the firewall rules on, only time sync, name lookups and update
  downloads get out
  ([step 19](#19-add-firewall-rules-to-limit-internet-access)).
  With Tailscale running, HTTPS, name lookups and UDP to any server are
  allowed, Eight Sleep's included.

## Updating

Use Settings > Software, or `fs-update` on the Pod. Schedules and alarms
pause for up to 5 minutes while Nightstand restarts. The app asks first if a
side is on or an alarm is near; `fs-update` doesn't, so run it with both
sides off and no alarm due.

You can go back to the previous version in Settings > Software; that
restores the code and that version's firewall rules, not an earlier
database. To start over, `fs-reset` on the Pod erases Nightstand's settings,
schedules and sleep data, but not its backups or the firmware's own raw
recordings.
[Nightstand shortcuts](#nightstand-shortcuts) has the details
and limits of `fs-update` and `fs-reset`.

## Nightstand shortcuts

Step 13 installs these. Run them on the Pod as root, over SSH or at the serial
console. If the shell says a command is not found, log out and back in.

- `fs-debug`: prints device and server status, resolver configuration and
  service logs. Check it before sharing and remove personal or network
  details you don't want public.
- `fs-restart`: stops and starts the free-sleep service, and starts the
  free-sleep-stream service only if Biometrics is on in the app; otherwise it
  leaves the stream stopped and disabled.
- `fs-reset-db`: saves a copy of the biometrics database in
  `/persistent/free-sleep-database-backups`, then deletes the database and
  creates it empty. A damaged database is copied as it is. Asks for
  confirmation first.
- `fs-reset`: permanently deletes Nightstand's settings, schedules and sleep
  data in `/persistent/free-sleep-data/`, then restarts Nightstand with empty
  settings and Biometrics off, so the stream stays stopped. If Nightstand or
  the stream won't stop, it deletes nothing. It keeps the backups in
  `/persistent/free-sleep-backups` and `/persistent/free-sleep-database-backups`
  and the firmware's own raw recordings in `/persistent`, which the archive
  can pick up again; delete the backups too to remove all sleep data. Asks
  for confirmation first.
- `fs-update`: selects the newest release allowed by your saved channel
  (stable selects stable releases; beta includes both channels) and uses the
  same backup and rollback steps as the app. To choose a channel or a
  specific version, use Settings > Software. If a side is on, an alarm is
  due within 15 minutes, or the bed's state can't be read, the app asks
  before going ahead. If the app didn't need to ask, it checks again just
  before Nightstand stops, and the update ends with nothing changed if the
  bed has come into use since. `fs-update` itself doesn't check, so run it
  with both sides off and no alarm due. From 3.6.0 on, the installed copy of
  the updater checks each download against the checksum (a fingerprint of
  the file) published for it in the release list, when one is published;
  every release I offer has one. Updating from 3.5.1 or earlier is not
  checked, because those versions have no checksum step, and needs
  more than 1,500 MB free on `/` and more than 2,000 MB on `/persistent`,
  because those versions' updaters check for that before they download
  anything. A Pod with less room can't take the update through the app or
  `fs-update`. The updater's checks after a restart are basic, so try your
  usual controls afterwards.
