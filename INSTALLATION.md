# Installing Nightstand

This guide installs Nightstand from scratch: you open the Pod, connect a
serial cable to its board, get a root shell and run the installer. A Pod 3
with an SD card skips the cable.

If your Pod already runs a free-sleep fork, use
[Coming from free-sleep](docs/COMING_FROM_FREE_SLEEP.md) instead.

- **Before:** [risks and limits](#what-to-know-first) ·
  [compatibility](#compatibility) · [tools](#tools-required)
- **Install:** [steps 1 to 20](#installation-steps) ·
  [final checks](#before-you-close-the-pod)
- **After:** [updating](#updating) · [shortcuts](#nightstand-shortcuts) ·
  [keeping Eight Sleep updates out](#keeping-eight-sleep-updates-out) ·
  [what connects to the internet](#what-nightstand-sends-to-the-internet)
- **Undo:** [going back to Eight Sleep](#going-back-to-the-eight-sleep-app) ·
  [what installation changes](#what-installation-changes-on-the-pod)

> Steps 1 to 12 come from upstream free-sleep's install guide, and I followed
> upstream's version of them for my own first install on a Pod 5. I have only
> a Pod 5, so I haven't tried the Pod 3 and Pod 4 parts (the SD card method,
> the teardown and the firmware reset), and they may be out of date. Ask
> [upstream free-sleep](https://github.com/throwaway31265/free-sleep) about
> those. For Pod 5 questions, or anything from step 13 on,
> [open an issue here](https://github.com/LTimothy/nightstand/issues).

## Before you start

1. Read [What to know first](#what-to-know-first).
2. Read
   [Going back to the Eight Sleep app](#going-back-to-the-eight-sleep-app)
   for your model. On a Pod 5 there is no tested way back.
3. Find your starting point:

| Your Pod | What you do | Start at |
| --- | --- | --- |
| Pod 3 with an SD card | Open the case to reach the card. No cable. | [The SD card method](#pod-3-with-an-sd-card), then [step 11](#11-disable-software-updates) |
| Pod 3 without an SD card, or Pod 4 | Open the Pod and connect a cable to its circuit board. | [Tools](#tools-required), then [step 1](#1-access-the-circuit-board) |
| Pod 5 | The same, but there are no teardown or board photos here yet. | [Tools](#tools-required), then read [step 1](#1-access-the-circuit-board) before you open it |

## What to know first

Nightstand is unofficial and comes with no warranty
([disclaimer](DISCLAIMER.md)).

### Going back

- **Pod 5:** there is no tested way back to Eight Sleep's software, so please
  don't reset one for now.
- **Any model:** I haven't tried Eight Sleep's reset after an install and
  haven't found anyone who has. After a reset the Pod updates its firmware,
  which can lock the bootloader, so you may not be able to install Nightstand
  again ([steps](#going-back-to-the-eight-sleep-app)).
- **If the Pod stops booting,** the serial cable gives you a root shell to
  repair it. Neither that nor switching to free-sleep restores Eight Sleep's
  software.
- **System files:** the installer keeps a copy of each one it changes
  ([how to put them back](#what-installation-changes-on-the-pod)). Undoing
  the changes hasn't been tried on a Pod 5.

### What you give up

- **Warranty and terms:** Eight Sleep doesn't support opening the Pod's case,
  which a first install needs. It may affect your warranty and conflict with
  Eight Sleep's terms, so read both first.
- **The Eight Sleep app:** the app, its membership features and firmware
  updates don't work on this Pod while Nightstand is installed.
- **Membership:** it continues until you change it with Eight Sleep. Some
  memberships include warranty coverage, so check yours first.

### What to expect

- **No login:** any device that can reach the Pod can control it, read its
  sleep data, and install, roll back or replace its software. Keep the Pod on
  a trusted network and do not expose it to the internet.
- **Alarms can be missed:** they are vibration only, and ring only while
  Nightstand is running and, unless you change a setting, the side is on. The
  app shows an alarm that couldn't ring as missed, but away mode and a paused
  schedule skip alarms without a notice. Keep another alarm until you trust
  your setup ([alarm rules](docs/FEATURES.md#alarms)).
- **Uploads to Eight Sleep:** its firmware still runs underneath and can
  upload raw sensor recordings unless the firewall rules are on
  ([installation step 19](#19-add-firewall-rules-to-limit-internet-access)).
- **If Nightstand stops:** alarms and temperature changes stop until it is
  back. The Pod keeps each side at its last temperature and turns it off by
  itself: a few minutes after the scheduled off time
  ([about 15 with "When I get up"](docs/FEATURES.md#smart-schedule)), or
  after 12 hours for a side turned on by hand.
- **Automatic restarts:** Nightstand restarts itself if it stops answering.
  On some Pod 5 hubs
  [a watchdog](#the-hardware-watchdog-on-some-pod-5-hubs) also restarts the
  Pod after a freeze.

### What happens if an install fails?

- **A first install:** recovery needs SSH ([step 18](#18-add-an-ssh-config))
  or the serial cable.
- **An update, or a switch from another free-sleep fork:** it keeps backups
  and tries to restore the previous version when startup fails
  ([details and limits](ops/ANTIBRICK.md#what-is-backed-up-and-checked)). If
  the app doesn't load afterwards, recovery needs SSH or the serial cable.

[The testing guide](docs/TESTING.md#hardware-checks) lists what was checked
on my Pod 5 and what wasn't.

## Compatibility

| Pod | Status |
| --- | --- |
| Pod 5 | The model I use and test on. |
| Pod 4 | Supported by upstream free-sleep. Owners have [reported](docs/TESTING.md#reports-from-other-owners) running Nightstand on one; I haven't tested it. |
| Pod 3, with or without an SD card | Supported by upstream free-sleep. Owners have [reported](docs/TESTING.md#reports-from-other-owners) running Nightstand on one; I haven't tested it. |
| Pod 1, Pod 2 | Not compatible. |
| Pod 6 | Unknown. |

A Pod 3 without an SD card has FCC ID 2AYXT61100001, printed on the back of
the Pod where the water tubes plug in.

> [!CAUTION]
> Pods on newer firmware can have a locked bootloader that blocks installation
> at step 4. It has been reported on Pod 5
> ([issue #6](https://github.com/LTimothy/nightstand/issues/6)) and Pod 4
> ([free-sleep issue #66](https://github.com/throwaway31265/free-sleep/issues/66)),
> and a firmware update could bring it to any model. Units kept offline before
> the update are not affected.

### Pod 3 with an SD card

You need a Linux computer.

1. Get root with blopker's
   [ZeroSleep guide](https://blopker.com/writing/04-zerosleep-1/) or
   Pixel-Meister's
   [SD card script](https://github.com/Pixel-Meister/freesleep_script/blob/main/modify_eight_sleep.sh).
2. As soon as you can SSH in as root, do
   [step 11](#11-disable-software-updates).
3. If you used a prebuilt image, set your own passwords with `passwd root`
   and `passwd rewt`, as in [step 7](#7-set-the-root-and-rewt-passwords).
4. Skip step 12 (the Pod is already on your network) and continue from
   [step 13](#13-install-the-nightstand-server).

Some prebuilt free-sleep SD images contain shared root and rewt passwords, and
an EyePhone Wi-Fi profile that auto-joins a hotspot with a shared key, as
reported in
[GoogleBot42's podd research](https://github.com/GoogleBot42/podd/blob/main/docs/research/connectivity-and-diff.md).

The installer checks for both and asks before each change (a non-interactive
run only warns):

- Set up your own Wi-Fi before removing EyePhone, and keep your SSH session
  open.
- It matches the Wi-Fi profile by name, so review it before you let it be
  removed: a profile of your own called EyePhone matches too.
- To check again later, run
  `bash /usr/local/lib/nightstand/live/scripts/check_image_credentials.sh` as
  root.

## Tools required

For the cable method only. The cable connects your computer to the board's
serial console (UART).

| Part | What it does |
| --- | --- |
| [TC2070-IDC ($50)](https://www.tag-connect.com/product/tc2070-idc) | A Tag-Connect cable whose spring pins press onto pads on the board, with no soldering. |
| [FTDI FT232RL ($13)](https://www.amazon.com/gp/product/B07TXVRQ7V/) | A USB-to-serial adapter. |
| [Dupont wires ($7)](https://www.amazon.com/Elegoo-EL-CP-004-Multicolored-Breadboard-arduino/dp/B01EV70C78) | Jumper wires to connect the cable to the adapter. |

- Instead of the Tag-Connect cable, you can solder the three required wires to
  the JTAG header.
- [Step 18](#18-add-an-ssh-config) needs an SSH key pair on your computer;
  `ssh-keygen` creates one.
- These steps are for Mac and Linux. On Windows you'll need to adapt them.

## Installation steps

From step 5, commands run on the Pod, first through the serial console and
later over SSH.

### 1. Access the circuit board

1. New Pod 5 only: install Nightstand before you set the Pod up in the Eight
   Sleep app. Both orders have a risk:
   - **App first:** setup can update the firmware, and some Pods on newer
     firmware have a locked bootloader with no known workaround. Which update
     locks it isn't known, and not every updated Pod is affected
     (see [Compatibility](#compatibility)).
   - **Nightstand first:** a few newer hubs don't heat or cool on their factory
     firmware, and need newer controller firmware, which Nightstand doesn't
     provide ([issue #19](https://github.com/LTimothy/nightstand/issues/19)).

   This advice rests on a few owners' reports. If your Pod is already set up,
   continue: step 4 shows whether it is locked.
2. Unplug the Pod.
3. Follow the teardown steps for your model:
   - [Pod 3](docs/pod_3_teardown)
   - [Pod 4](docs/pod_4_teardown) ([written instructions](docs/pod_4_teardown/instructions.md))
   - Pod 5: no teardown or board photos here yet, and pull requests with
     photos are welcome. If you're unsure how to open it or where the cable
     goes, [open an issue](https://github.com/LTimothy/nightstand/issues)
     before you start.

### 2. Connect to the device

> [!WARNING]
> The board's serial pins run at 3.3V, and the adapter's 5V setting can damage
> them. Set the voltage jumper before connecting anything.

1. Keep the Pod unplugged from power and from the mattress cover.
2. Set the FTDI adapter's voltage jumper to 3.3V
   ([photo](docs/jtag/4_module_connection.png)).
3. Connect the Tag-Connect cable to the adapter with Dupont wires, following
   the images in [docs/jtag/](docs/jtag/).
4. Connect the Tag-Connect cable to the circuit board:
   - [Pod 3](docs/pod_3_teardown/7_pod_3_board_connection.jpeg)
   - [Pod 4](docs/pod_4_teardown/2_circuit_board.png)
   - Pod 5: no photo yet. Don't guess at the pads (see step 1).
5. Plug the FTDI adapter into your computer.

### 3. Get minicom ready on your computer

1. Install minicom, a serial terminal, with `brew install minicom` (Mac) or
   `sudo apt install minicom` (Debian/Ubuntu).
2. Run `ls /dev/tty*` and note the list.
3. Unplug the adapter and run it again. The entry that disappeared is the
   adapter: on a Mac something like `/dev/tty.usbserial-B0010NHK`, on Linux
   usually `/dev/ttyUSB0`.
4. Plug the adapter back in.
5. Start minicom with your device's name in this command (the baud rate is
   921600):

   ```bash
   minicom -b 921600 -o -D /dev/tty.usbserial-B0010NHK
   ```

You should see a screen like this one. If minicom can't open the device, check
the name again.

![minicom](docs/installation/0_minicom.png)

### 4. Plug the power into the Pod

> [!CAUTION]
> Pods on newer firmware may not show `Hit any key to stop autoboot` and boot
> straight through. If yours does, **stop here**. There is no software
> workaround yet
> ([issue #6](https://github.com/LTimothy/nightstand/issues/6)). Don't hold the
> hub's button while plugging it in: that is Eight Sleep's factory reset.

1. Plug in the Pod's power and watch minicom.
2. When `Hit any key to stop autoboot` appears, press a key (Ctrl+C works).

   ![Interrupt](docs/installation/1_interrupt.png)

3. If it worked, you'll see this prompt:

   ![Interrupt success](docs/installation/2_shell.png)

If it didn't:

- The Pod keeps booting: unplug the power and try again.
- Output appears but key presses do nothing: hardware flow control is a common
  cause. Press Ctrl+A, then O, open "Serial port setup", and set Hardware
  Flow Control to No.

### 5. Modify the boot environment

These commands tell the Pod to boot once into a root shell. The change isn't
saved, so the reboot in step 9 goes back to a normal boot.

1. Check which slot the Pod boots from. Type this at the bootloader prompt:

   ```text
   printenv current_slot
   ```

2. If it prints `current_slot=a`, type these two lines:

   ```text
   setenv bootargs "root=PARTLABEL=rootfs_a rootwait init=/bin/bash"
   run bootcmd
   ```

If it prints anything else, stop, and don't substitute another partition
name:

- Pod 3 or Pod 4: reset the firmware (see
  [Going back to the Eight Sleep app](#going-back-to-the-eight-sleep-app))
  and start again. If it still isn't `a`, open an issue.
- Pod 5: there is no tested firmware reset yet, so open an issue without
  going further.

### 6. Mount the file system

These commands mount the system folders and make the root file system
writable, so type carefully from here on.

```bash
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
mount -t tmpfs tmpfs /run
mount -o remount,rw /
```

### 7. Set the root and rewt passwords

Both accounts have full access to the Pod. Set a password on each:

```bash
passwd root
passwd rewt
```

- Keep a record of the root password. Without it or an SSH key, the only way
  back in is the cable.
- Change rewt's too: Eight Sleep set its current password when the image was
  built. The installer warns if it is still the original.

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

> [!WARNING]
> Do this as soon as you're logged in, whichever way you got in. Until you do,
> the Pod can update its firmware on its own and lock you out.

These commands stop, disable and mask Eight Sleep's update and telemetry
services:

```bash
# First save which of these are enabled, so they can be restored later
[ -e /persistent/nightstand-stock/unit-states.txt ] || { mkdir -p /persistent/nightstand-stock && for unit in swupdate-progress swupdate defibrillator eight-kernel telegraf vector frankenfirmware dac swupdate.socket; do echo "$unit $(systemctl is-enabled $unit 2>/dev/null || echo unknown)"; done > /persistent/nightstand-stock/unit-states.txt; }
systemctl disable --now swupdate-progress swupdate defibrillator eight-kernel telegraf vector frankenfirmware dac swupdate.socket
systemctl mask swupdate-progress swupdate defibrillator eight-kernel telegraf vector frankenfirmware dac swupdate.socket swupdate-usb@
```

Errors saying a unit isn't loaded or doesn't exist are expected, since not
every Pod has all of these.

On a Pod 5 these masks do not stop every update path; step 19
[adds more guards](#keeping-eight-sleep-updates-out).

### 12. Set up internet access

Pod 3 with an SD card: skip this step.

1. Check whether the Pod is already online, as it is if it was set up in the
   Eight Sleep app:

   ```bash
   nmcli -t -f NAME,DEVICE connection show --active
   ```

2. If that lists a connection on `wlan0`, go to step 13. Adding a second
   profile to a Pod that is already connected has left it off Wi-Fi after a
   reboot.
3. Otherwise, replace `WIFI_NAME` (it appears twice) and `PASSWORD` with your
   network's name and password:

   ```bash
   nmcli connection add type wifi con-name "WIFI_NAME" ifname wlan0 ssid "WIFI_NAME" wifi-sec.key-mgmt wpa-psk wifi-sec.psk "PASSWORD" ipv4.method auto ipv6.method auto
   nmcli connection reload
   ```

Use the same home network as your computer and phone. Upstream's guide advises
against a guest network without giving a reason. The Pod needs internet access
for the next step, and step 19 limits it afterward.

#### Optional: stop the blinking blue light

The light means "waiting to be set up". This copies the Wi-Fi profiles, then
changes the ID of the one you just added. Change only that one: giving every
profile the same ID can keep the Pod off Wi-Fi after a reboot.

```bash
cp -a /persistent/system-connections /persistent/system-connections.stock
sed -i 's/uuid=.*/uuid=700a7a76-2105-4f46-b1b4-c9f3c791c440/' "/persistent/system-connections/WIFI_NAME.nmconnection"
nmcli connection reload
```

If the Pod does not rejoin Wi-Fi after a reboot, put the copied profiles back
over the serial console and reboot:

```bash
rm -rf /persistent/system-connections && cp -a /persistent/system-connections.stock /persistent/system-connections && reboot
```

### 13. Install the Nightstand server

1. Download the installer so you can read it first, then run it:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/LTimothy/nightstand/main/scripts/install.sh -o /tmp/nightstand-install.sh
   bash /tmp/nightstand-install.sh
   ```

2. Wait for your dac.sock path, then `Installation complete!`. On a Pod 5,
   the prompt takes about another minute to come back while it tries the
   [watchdog](#the-hardware-watchdog-on-some-pod-5-hubs).
3. Read any warnings above `Installation complete!`. If the path doesn't end
   in `dac.sock`, open an issue before going further.

If something goes wrong:

- A certificate error: check the Pod's clock with `date`. A clock that is far
  off breaks HTTPS.
- "older than this installer supports": run the command again with
  `NIGHTSTAND_CHANNEL=beta` in front of it. That also changes the saved
  channel to beta.

#### What the installer does

- **Release:** it downloads the newest Nightstand release, which may be a
  beta, and saves that release's channel for later updates and reinstalls. To
  follow stable releases, choose Stable in Settings > Software.
- **Checksum:** it checks the release against its published checksum when one
  exists, which catches a corrupted download. On a first install the checksum
  comes from the same download, so it can't catch a swapped one, and no check
  catches a compromised GitHub account. [Updates](#fs-update) differ.
- **Start and restart:** Nightstand starts on boot and is restarted if it
  stops answering for 3 minutes, except during an install, reset, update,
  rollback or fork switch.
- **Names:** Nightstand keeps free-sleep's folder and service names, so
  you'll see `free-sleep` in paths and commands.

#### Running it over an existing install

- The installer keeps that install as the rollback copy and checks the new
  server for up to about 4 minutes. Until that passes, a failure or
  interruption puts the previous install back, unless Nightstand or the
  stream won't stop, which needs manual recovery.
- It refuses to run during another install, reset, update, rollback or fork
  switch.
- After a power loss during an update swap, Nightstand makes one recovery
  attempt 45 seconds after boot. A timeout or failed restore needs manual
  recovery
  ([details and limits](ops/ANTIBRICK.md#recovery-after-a-power-loss)).

#### The hardware watchdog on some Pod 5 hubs

On some Pod 5 hubs, the installer ends by turning on the hardware watchdog,
which restarts the Pod about 30 seconds after a freeze. Other models get no
restarts.

- Trying it can restart the Pod once.
- With it on, a network watchdog can also restart the Pod after a long Wi-Fi
  outage. Whether a restart brings Wi-Fi back isn't confirmed yet.
- I checked the hardware watchdog on one Pod 5 hub, not yet on others.
- To turn it off, run
  `bash /usr/local/lib/nightstand/live/scripts/setup_watchdog.sh --remove`
  ([which hubs, how and how often](ops/ANTIBRICK.md#health-check-and-watchdogs)).

### 14. Get your Pod's IP address

```bash
nmcli -g ip4.address device show wlan0
```

The Pod's IP address is the part before `/24`:

```text
192.168.1.50/24
```

### 15. Open the Nightstand web app

1. Use a phone or computer on the same Wi-Fi network as the Pod.
2. Open the Pod's IP address on port 3000. With the example address above,
   that's `http://192.168.1.50:3000/`.
3. Set your time zone under Settings > Bed and sides before using schedules.

- **No login:** any device that can reach the Pod can control it
  ([details](#what-to-expect)). Use a trusted local network, do not
  port-forward it to the public internet, and restrict access if you set up
  Tailscale.
- **Other addresses:** `eight-pod.local`, bare hostnames and names ending in
  `.lan`, `.home.arpa` or `.internal` are also accepted. A Tailscale MagicDNS
  name ending in `.ts.net` is accepted when it matches the hostname used to
  reach the Pod.

The app looks dimmed until the Pod is connected to the mattress cover.

![Web App](docs/installation/4_web_app.png)

### 16. Save the web app to your home screen

- iPhone and iPad: open the app in Safari, tap the share icon, then "Add to
  Home Screen".
- Android: open the app in Chrome, tap the three-dot menu, then "Add to Home
  screen" (sometimes shown as "Install app").

### 17. Check that Nightstand starts on boot

1. Unplug the Pod's power and plug it back in.
2. Wait up to about four minutes, then open the app from another device.
3. If it loads, even dimmed, Nightstand starts on boot. That shows only that
   the server answered; you check heating and cooling
   [before you close the Pod](#before-you-close-the-pod).
4. Log in again in minicom as in step 10 (Pod 3 with an SD card: over SSH).

### 18. Add an SSH config

This lets you reach the Pod over the network instead of the cable. The script:

- replaces the Pod's SSH server and client configuration, with SSH on port
  8822 and password login for root still allowed;
- deletes the existing keys in `/etc/ssh/authorized_keys`;
- asks you to paste one public key, which it saves in
  `/home/root/ssh/authorized_keys`.

If you're connected over SSH (Pod 3 with an SD card), the port or key you used
may stop working, so keep that session open until a new connection on port
8822 works.

1. Run the script on the Pod, and press Enter to continue:

   ```bash
   sh /usr/local/lib/nightstand/live/scripts/setup_ssh.sh
   ```

2. When it asks for your public key, paste the contents of the file ending in
   `.pub` (such as `~/.ssh/id_ed25519.pub`), never the one without it.
3. From your computer, connect with `ssh root@<POD_IP> -p 8822`.

### 19. Add firewall rules to limit internet access

Without these rules, Eight Sleep's firmware can upload its raw sensor
recordings. With them, most internet access is blocked.

```bash
sh /usr/local/lib/nightstand/live/scripts/block_internet_access.sh
```

What the rules do:

- **Still allowed:** time sync, and name lookups only to the resolvers your
  network had set when the script ran (it prints them). HTTPS and UDP to any
  server stay open while Tailscale runs.
- **Local access keeps working:** the rules allow the private ranges and the
  network the Pod is on when the script runs.
- **Update hosts:** the script also blocks Eight Sleep's
  [update hosts](#keeping-eight-sleep-updates-out).

Run the script again:

- after moving the Pod to another network. If the new one is outside `10.`,
  `192.168.` and `172.16.` through `172.31.`, it is cut off until you do, and
  the old one stays allowed;
- after starting or stopping Tailscale
  ([details](docs/REMOTE_ACCESS.md#5-turn-the-firewall-back-on)).

To undo the rules:

```bash
sh /usr/local/lib/nightstand/live/scripts/unblock_internet_access.sh
```

- The rules come back at the next reboot, update, rollback, fork switch or
  Biometrics install. Nightstand has no setting to keep them off.
- Updates open only HTTPS and name lookups while they download, then apply
  these rules even if you skipped this step.
- The Biometrics install lifts the rules only while it downloads.

### 20. Remote access with Tailscale (optional)

See [Remote access with Tailscale](docs/REMOTE_ACCESS.md). Start Tailscale
before you rerun the step 19 script.

## Before you close the Pod

Pod 3 with an SD card: skip steps 2 and 3.

1. From your computer, check that `ssh root@<POD_IP> -p 8822` works and the
   web app loads. If either fails, fix it while the cable is still connected.
2. Unplug the power, then disconnect the Tag-Connect cable.
3. Put the case back together (Pod 4:
   [putting it back together](docs/pod_4_teardown/instructions.md#putting-it-back-together)).
4. Connect the Pod to the cover as you normally would, with nobody on the
   bed, and plug the power back in.
5. In the web app, set one side to the highest temperature and the other to
   the lowest.
6. Check that the temperature actually changes, by hand or with a thermometer.
   If it doesn't, turn both sides off and see
   [below](#if-the-temperature-doesnt-change).
7. Turn both sides off.

Biometrics (sleep tracking) is off by default
([how to turn it on](biometrics/BIOMETRICS.md#turning-it-on)).

### If the temperature doesn't change

Open an issue with your Pod model, Nightstand version and what you saw.
Output of [`fs-debug`](#nightstand-shortcuts) can help. On a Pod 5 where
neither side heats or cools, also include the output of:

```bash
journalctl -u frank -b --no-pager | grep -E 'fdc1004|temps 0.00|current frozen FW version'
```

- `[fdc1004] failed to write config` with temps stuck at `0.00` has been
  reported on newer hubs running controller firmware 1.4.19. My Pod 5 runs
  1.4.19 normally and never logs that line.
- `[i2c2] probe: failure` and a `locked (temp_invalid)` line at startup are
  normal on my Pod 5.

## Keeping Eight Sleep updates out

Step 11 masks the update services, but on a Pod 5 Eight Sleep's
`/opt/eight/bin/swupdate.sh` runs the updater directly, which masks do not
stop. The firewall script (`block_internet_access.sh`) adds two more guards:

- It adds a block between `# nightstand-block-start` and
  `# nightstand-block-end` in `/etc/hosts` that points `update-api.8slp.net`,
  `raw-api-upload.8slp.net`, `device-api.8slp.net`, `device-api-ws.8slp.net`
  and `remote-connectivity-api.8slp.net` at `0.0.0.0` and `::`. On a Pod 5
  the hosts file is kept across restarts.
- It masks `swupdate-usb@.service`, so a USB drive cannot start an update.

The script runs again with every update, rollback, restore and fork switch, so
an existing install gets these with its next update.

Eight Sleep's cloud agent (capybara) keeps running, because on a Pod 5
Eight Sleep's own `/opt/eight/bin/frank.sh` waits for it before starting the
firmware. The firewall and the hosts block refuse its connections. With
Tailscale running, the firewall
[opens HTTPS to any host](docs/REMOTE_ACCESS.md#5-turn-the-firewall-back-on),
and the hosts block still covers the hosts above.

### Boot rescue and the other boot slot

A stock update can also change the boot setting that lets you rescue a Pod
over the serial cable. Check it over SSH as root:

```bash
fw_printenv bootdelay
```

At -2 or below, serial rescue will not work. Restore it with:

```bash
fw_setenv bootdelay 2
```

System status shows this as a Boot rescue row, read about once an hour. It
also warns when the boot settings list a different slot for the next restart,
which can mean a stock update is waiting. If you see that, do not restart or
unplug the Pod, and open an issue on GitHub. None of this helps a Pod that was
already locked before Nightstand was installed.

#### What the other slot is

The hub keeps a second copy of its system, which stays stock: online, with
Eight Sleep updates on, and no way for you to log in over SSH. The install and
every update mark the running slot good (Boot rescue shows this), so the hub
should not start the other slot on its own.

#### Prepare a way back in (optional)

Turn on Settings > Features > Rescue > SSH access to the other boot slot (it
shows only when the other slot has what it needs), or run this once as root
over SSH:

```bash
bash /usr/local/lib/nightstand/live/scripts/boot_slot.sh other-access
```

On the other slot, it:

- copies your SSH keys there so you can log in as `rewt` on port 8822;
- gives `rewt` the same password as on this slot so `sudo` works;
- switches off that slot's updater so it cannot overwrite Nightstand;
- gives it a firewall that keeps it on your home network but off the
  internet.

It changes nothing else there, and nothing at all if that slot's firewall
service, updater, SSH setup or sudo rule isn't the stock one it relies on.
This was checked on a Pod 5.

It saves the files it changes first; `other-undo` puts them back and
`other-status` shows the state. With the switch on, Nightstand prepares the
slot again when it starts, so turn the switch off to undo.

#### If the hub starts the other slot

These steps work only if you prepared it as above.

1. Log in as `rewt` on port 8822. That slot makes new SSH host keys the first
   time it starts, so your SSH client will warn that the host key changed. If
   your Wi-Fi was set up by the Eight Sleep app, the system restarts itself
   every few minutes while it has no internet; SSH still works between
   restarts.
2. Run `sudo fw_setenv current_slot <letter>`, where `<letter>` is the slot
   Nightstand is on (`a` or `b`, not the one you are logged in to).
3. Run `sudo fw_setenv boot_<letter>_success 1` with the same letter. This
   marks that slot good, so the Pod does not fall back to the other slot
   again.
4. Reboot to bring Nightstand back.

## Going back to the Eight Sleep app

> [!CAUTION]
> Please don't reset a Pod 5 for now. I haven't tried a reset after an install
> and haven't found anyone who has, and you may not be able to install
> Nightstand again ([why](#pod-5)).

These are upstream's steps. I haven't tried them after a Nightstand install on
any model. To go back to an earlier Nightstand release or to upstream
free-sleep instead, see
[Coming from free-sleep](docs/COMING_FROM_FREE_SLEEP.md#going-back).

First copy any data you want to keep to your computer, for example with
`scp -r -P 8822 root@<POD_IP>:/persistent/free-sleep-data ./pod-data`.
I haven't run this exact command against a Pod.

1. If the Pod is still on your Eight Sleep account, open the app, manage the
   Pod and remove it from your account.
2. Reset the firmware:
   - [Pod 3](docs/pod_3_teardown/6_firmware_reset.jpeg)
   - [Pod 4](docs/pod_4_teardown/3_reset_firmware.png)
   - Pod 5: please don't reset for now.
3. Set up the Pod as a new Pod in the app. It may then update its firmware on
   its own.

On any model, do not try to go back by re-enabling the services step 11 turned
off: that lets the Pod update its firmware, which can remove the root access
you set up, and I haven't tried it. Each change and its undo is
[listed below](#what-installation-changes-on-the-pod).

### Pod 5

Eight Sleep's support page gives the same reset as for Pod 2 through Pod 4:
hold the small button on the back of the hub while you plug it in, release
when the light blinks green, and wait for blue. I haven't tried it after an
install and haven't found anyone who has, so please don't do it for now.

Once it is set up in the app again, the Pod updates its firmware, and some
Pod 5 units on newer firmware have a locked bootloader
([issue #6](https://github.com/LTimothy/nightstand/issues/6)), so you may not
be able to install Nightstand again. If the Pod stops booting, the serial
cable is the only known way back in.

## What installation changes on the Pod

Nightstand never replaces Eight Sleep's programs. It changes the system
settings below, and since 3.6.0 it saves each one the first time it changes
it, in /persistent/nightstand-stock/.

On Pod 5, undoing all of this has not been tried, and there is no checked
firmware reset, so treat these steps as information, not a tested way back.

### Restoring a saved file

Check `recorded.txt` first: it says whether each copy is the original or was
taken after Nightstand had already changed it. A copy marked
`after-nightstand` does not bring back Eight Sleep's settings.

| What was saved | What it means | To restore |
| --- | --- | --- |
| A copy | The file, or the target of a symlink that could be read | Copy it back |
| `NAME.absent` | The file did not exist | Remove the replacement |
| `NAME.link` | A symlink whose target was missing | Recreate the symlink to the target in `.link` |

### Changes from the install steps

| Change | Made by | Original saved as | How to undo |
| --- | --- | --- | --- |
| Eight Sleep's update and cloud services disabled and masked | step 11 | `unit-states.txt` | `systemctl unmask` and `systemctl enable` each unit listed as enabled there. This lets the Pod update its firmware, which can remove root access. |
| SSH server config, client config, keys and service replaced | step 18 (`setup_ssh.sh`) | `sshd_config`, `ssh_config`, `authorized_keys`, `sshd.service` | Restore the first three under /etc/ssh/ and `sshd.service` under /etc/systemd/system/, run `systemctl daemon-reload` and restart sshd. Step 18 removed /etc/ssh/authorized_keys and put your key in /home/root/ssh/authorized_keys. Keep a working SSH session open while you do. |
| Firewall rules replaced | step 19 (`block_internet_access.sh`) | `iptables.rules` and `ip6tables.rules` are live snapshots from `iptables-save` and `ip6tables-save`; `*.rules.file` saves the rules files from /etc/iptables/ | Use `iptables-restore` and `ip6tables-restore` with the live snapshots. Restore the rules files under /etc/iptables/ from `*.rules.file` or their markers. |
| Eight Sleep's update hosts blocked in /etc/hosts | step 19 (`block_internet_access.sh`) | none | Delete the lines between `# nightstand-block-start` and `# nightstand-block-end` in /etc/hosts, markers included. |
| USB update unit masked | step 11 and step 19 | none | `systemctl unmask swupdate-usb@.service`. This lets the Pod install updates from a USB drive. |
| Time sync servers changed | step 19 | `timesyncd.conf` | Restore it under /etc/systemd/ and restart systemd-timesyncd. |
| Wi-Fi profile UUIDs rewritten | step 12 | `/persistent/system-connections.stock/` (only if you made the copy in step 12) | Copy the files back to /persistent/system-connections/ and restart NetworkManager. |
| Hardware watchdog enabled where the script's Pod 5 checks pass | step 13 (`setup_watchdog.sh`) | not needed | See [Hardware watchdog](#hardware-watchdog). Do it before removing /home/dac/free-sleep. |
| Nightstand's services, timers, sudoers rules and memory limits added | step 13 | not needed | Stop and disable Nightstand's services and timers before removing the free-sleep units and their drop-ins under /etc/systemd/system/, /etc/sudoers.d/dac and /home/dac/free-sleep. Run `systemctl daemon-reload` after removing the units. |

### Changes only if you turn a switch on

To undo one, turn its switch off under Settings > Features. If Nightstand is
no longer running, use the command in the notes below.

| Switch | What changes | Made by | Original saved as |
| --- | --- | --- | --- |
| [Keep the system log in memory](#system-log-in-memory) | The system log is kept in memory. | `journal_storage.sh` | `journald-10-nightstand-memory.conf.absent` |
| [Write flash less often](#write-flash-less-often) | `/persistent` commits every 60 s. A power cut can lose up to the last minute of sensor recordings and logs. | `flash_commit.sh` | none (nothing is saved) |
| [Keep raw sensor data in memory](#raw-sensor-data-in-memory) | Eight Sleep's firmware starts in a memory folder. About the last 30 minutes of raw recordings stay in memory, and a power cut or restart loses them. | `raw_in_memory.sh` | `frank-20-nightstand-raw-in-memory.conf.absent` |
| [SSH access to the other boot slot](#boot-rescue-and-the-other-boot-slot) | The other boot slot is prepared for SSH: your keys, the `rewt` password, its updater off, a firewall. | the switch, or `boot_slot.sh other-access` | `/persistent/nightstand-other-slot/` |

If you prepared the other boot slot with the command instead of the switch,
run `bash /usr/local/lib/nightstand/live/scripts/boot_slot.sh other-undo` as
root.

### Notes on undoing

#### Hardware watchdog

Run `bash /usr/local/lib/nightstand/live/scripts/setup_watchdog.sh --remove`
as root.

- It removes /etc/systemd/system.conf.d/10-nightstand-watchdog.conf and the
  trial copy under /run/systemd/system.conf.d/, and later installs and updates
  keep it off.
- If the kernel cannot stop the running watchdog, or systemd cannot reload
  the setting, it turns off only after a restart.

#### System log in memory

If Nightstand is no longer running, run
`bash /usr/local/lib/nightstand/live/scripts/journal_storage.sh disk` as root.

- Either way, that removes
  /etc/systemd/journald.conf.d/10-nightstand-memory.conf, and the log goes
  back on flash at the next restart.
- Old log files left on flash are removed once the log is in memory and
  cannot be restored; the folders are kept.

#### Write flash less often

- Installing or rolling back to a release without the switch, switching to
  upstream free-sleep, or restoring another fork puts the stock 5 s back.
- Otherwise run
  `bash /usr/local/lib/nightstand/live/scripts/flash_commit.sh default` as
  root, or restart the Pod, which goes back to the stock 5 s until the server
  starts.

#### Raw sensor data in memory

Eight Sleep's firmware starts from a copy of its own start script that works
in a memory folder instead of /persistent. The firmware program itself is not
changed. This has been tested on Pod 5 only. Its copy and settings are in
/usr/local/lib/nightstand/raw-in-memory, which turning it off removes. It can
also [turn itself off](docs/FEATURES.md#storage).

If Nightstand is no longer running, run
`bash /usr/local/lib/nightstand/raw-in-memory/raw_in_memory.sh disable` as
root. Either way, turning it off:

1. removes /etc/systemd/system/frank.service.d/20-nightstand-raw-in-memory.conf
   and stops the firmware;
2. copies back to /persistent any file it replaced in the memory folder;
3. starts the firmware the usual way (heating and cooling stop briefly);
4. copies the recordings still in memory into
   /persistent/free-sleep-data/raw-archive, or into /persistent when that
   copy cannot run.

If any recording cannot be copied, it leaves the memory folder
(/run/nightstand-raw) in place, and the next restart, including the daily one,
loses what is in it. Copy them out first.

Installing or rolling back to a release without the switch, switching to
upstream free-sleep, or restoring another fork also turns it off. A restart of
the Pod alone does not.

### Coming from another fork

See [Coming from free-sleep](docs/COMING_FROM_FREE_SLEEP.md#what-changes) for
legacy cron jobs, services and settings.

## What Nightstand sends to the internet

Nightstand has no error reporting or analytics.

- **The app** fetches only the release list and changelog from GitHub
  ([a browser test](app/e2e/privacy.spec.ts) on the demo build checks this).
- **Installs and updates** download from GitHub and npm, Node through Volta
  and, for Biometrics, Python packages from PyPI. The installer also reads
  the time from google.com.
- **With the firewall rules on,** only time sync, name lookups and update
  downloads get out
  ([step 19](#19-add-firewall-rules-to-limit-internet-access)).
- **With Tailscale running,** HTTPS, name lookups and UDP to any server are
  allowed, Eight Sleep's included.

## Updating

Use Settings > Software, or [`fs-update`](#fs-update) on the Pod.

- **Update with both sides off and no alarm due.** Schedules and alarms pause
  for up to 5 minutes while Nightstand restarts. `fs-update` doesn't check
  for either.
- **To go back,** use the previous version in Settings > Software. That
  restores the code and that version's firewall rules, not an earlier
  database.
- **To start over,** use [`fs-reset`](#fs-reset) on the Pod. It erases
  Nightstand's settings, schedules and sleep data.

## Nightstand shortcuts

Run these on the Pod as root. If the shell says a command is not found, log
out and back in.

| Command | What it does |
| --- | --- |
| `fs-debug` | Prints device and server status, resolver configuration and service logs. Check it before sharing and remove personal or network details you don't want public. |
| `fs-restart` | Stops and starts the free-sleep service, and starts free-sleep-stream only if Biometrics is on; otherwise it leaves the stream stopped and disabled. |
| `fs-update` | Installs the newest release your channel allows ([details](#fs-update)). |
| `fs-reset-db` | Asks for confirmation, saves a copy of the biometrics database in `/persistent/free-sleep-database-backups`, then deletes the database and creates it empty. A damaged database is copied as it is. |
| `fs-reset` | Asks for confirmation, then permanently deletes Nightstand's settings, schedules and sleep data ([details](#fs-reset)). |

### fs-update

`fs-update` follows your saved channel (beta includes both channels) and uses
the same backup and rollback steps as the app. To choose a channel or a
version, use Settings > Software.

- **Bed in use:** `fs-update` doesn't check, so run it with both sides off
  and no alarm due. The app asks before going ahead if a side is on, an alarm
  is due within 15 minutes, or the bed's state can't be read. If it didn't
  need to ask, it checks again just before Nightstand stops, and ends the
  update with nothing changed if the bed has come into use.
- **Checksums:** from 3.6.0 on, the installed updater checks each download
  against the checksum in the release list, when one is published; every
  release I offer has one.
- **From 3.5.1 or earlier:** the download is not checked, because those
  versions have no checksum step. Their updaters also need more than 1,500 MB
  free on `/` and more than 2,000 MB on `/persistent` before they download
  anything. A Pod with less room can't take the update through the app or
  `fs-update`.
- **Afterwards:** the updater's checks after a restart are basic, so try your
  usual controls.

### fs-reset

- **Deletes:** Nightstand's settings, schedules and sleep data in
  `/persistent/free-sleep-data/`, permanently. Nightstand then restarts with
  empty settings and Biometrics off, so the stream stays stopped. If
  Nightstand or the stream won't stop, it deletes nothing.
- **Keeps:** the backups in `/persistent/free-sleep-backups` and
  `/persistent/free-sleep-database-backups`, and the firmware's own raw
  recordings in `/persistent`, which the archive can pick up again. Delete
  the backups too to remove all sleep data.
