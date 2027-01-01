# Remote access with Tailscale

Use the web app away from home, without exposing the Pod to the public
internet. By default you can reach it only from your home Wi-Fi.
[Tailscale](https://tailscale.com) is a third-party service that puts your
phone and the Pod on a private encrypted network (a "tailnet"). Check its
[pricing and eligibility](https://tailscale.com/pricing) first.

**Steps:** [install](#1-install-tailscale-on-the-pod) ·
[log in](#2-log-the-pod-in-to-your-tailnet) ·
[HTTPS](#3-turn-on-https-and-serve) ·
[firewall](#5-turn-the-firewall-back-on) ·
[your phone](#6-use-the-pod-from-your-phone) ·
[check it](#7-check-it-works) · [remove it](#removing-tailscale)

> These steps come from jmew/free-sleep's install guide, adapted for
> Nightstand's firewall and origin check. I haven't run them on my own Pod
> or rechecked Tailscale's commands, version or console labels, so check you
> can still reach the Pod after each step. For Tailscale itself see
> [its documentation](https://tailscale.com/docs/); for the Nightstand parts,
> [open an issue here](https://github.com/LTimothy/nightstand/issues).

> [!WARNING]
> The web app has no login: anyone who can reach the Pod over Tailscale has
> [the same control](../INSTALLATION.md#what-to-expect) as at home.
>
> - Limit which tailnet users and devices can reach the Pod with
>   [Tailscale's access controls](https://tailscale.com/docs/features/access-control/acls).
> - Do not expose the app with port forwarding or Tailscale Funnel.

Commands run on the Pod as root over SSH unless a step says otherwise.

## 1. Install Tailscale on the Pod

**Turn the firewall off for now.** It blocks the download, and is probably on:
[installation step 19](../INSTALLATION.md#19-add-firewall-rules-to-limit-internet-access),
a fork switch and every update turn it on. While it is off, Eight Sleep's
firmware can upload raw sensor recordings, so go through to step 5 in one
sitting.

```bash
sh /usr/local/lib/nightstand/live/scripts/unblock_internet_access.sh
```

If you stop before step 5, stop Tailscale if you started it (see
[Removing Tailscale](#removing-tailscale)), then turn the firewall back on
with `sh /usr/local/lib/nightstand/live/scripts/block_internet_access.sh`.

**Check for the tun device and set the version.** Edit the `VERSION` line to
the newest arm64 version on
[pkgs.tailscale.com](https://pkgs.tailscale.com/stable/#static):

```bash
# Confirm the kernel exposes /dev/net/tun
ls -la /dev/net/tun || modprobe tun

# Example: the current stable version in October 2026. Check for a newer one.
VERSION=1.102.4
```

**Download and check it.** It should print `OK`. If the checksum doesn't
match, `exit 1` ends your shell session before anything is installed; log
back in and download again.

```bash
TARBALL=tailscale_${VERSION}_arm64.tgz
cd /tmp
curl -fLO "https://pkgs.tailscale.com/stable/${TARBALL}"
curl -fsSL "https://pkgs.tailscale.com/stable/${TARBALL}.sha256" -o "${TARBALL}.sha256"
[ "$(awk '{print $1}' "${TARBALL}.sha256")" = "$(sha256sum "${TARBALL}" | awk '{print $1}')" ] \
  && echo OK || { echo CHECKSUM_MISMATCH; exit 1; }
```

**Install and start it.**

```bash
# Binaries on the root file system, state on the persistent partition
mkdir -p /opt/tailscale /persistent/tailscale-state
chmod 0700 /persistent/tailscale-state
tar -C /opt/tailscale --strip-components=1 -xzf "${TARBALL}"
ln -sf /opt/tailscale/tailscale  /usr/sbin/tailscale
ln -sf /opt/tailscale/tailscaled /usr/sbin/tailscaled
rm "${TARBALL}" "${TARBALL}.sha256"

cat > /etc/default/tailscaled <<'EOF'
PORT="41641"
FLAGS=""
EOF

# --statedir is needed as well as --state with a custom state path;
# without it HTTPS certificates fail with "no TailscaleVarRoot".
cat > /etc/systemd/system/tailscaled.service <<'EOF'
[Unit]
Description=Tailscale node agent
Documentation=https://tailscale.com/docs/
Wants=network-pre.target
After=network-pre.target NetworkManager.service systemd-resolved.service

[Service]
EnvironmentFile=/etc/default/tailscaled
ExecStart=/opt/tailscale/tailscaled --statedir=/persistent/tailscale-state --state=/persistent/tailscale-state/tailscaled.state --socket=/run/tailscale/tailscaled.sock --port=${PORT} $FLAGS
ExecStopPost=/opt/tailscale/tailscaled --cleanup
Restart=on-failure
RuntimeDirectory=tailscale
RuntimeDirectoryMode=0755
CacheDirectory=tailscale
CacheDirectoryMode=0750
Type=notify

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now tailscaled
systemctl status tailscaled   # expect: Active: running, "Needs login:"
```

## 2. Log the Pod in to your tailnet

1. Run this. It prints a login URL (`https://login.tailscale.com/a/...`):

   ```bash
   tailscale up --hostname=eight-pod --accept-routes=false --advertise-exit-node=false
   ```

2. Open the URL in any browser, sign in to Tailscale and approve the device.
3. Check it:

   ```bash
   tailscale status     # should show eight-pod with a 100.x.y.z address
   ```

## 3. Turn on HTTPS and Serve

This lets you reach the Pod at `https://eight-pod.<tailnet>.ts.net`. If the
labels have changed, see Tailscale's
[Serve documentation](https://tailscale.com/docs/features/tailscale-serve).

1. Open <https://login.tailscale.com/admin/dns>, find "HTTPS Certificates"
   and choose Enable HTTPS. This makes the Pod's Tailscale hostname and your
   tailnet name public in certificate logs.
2. Open <https://login.tailscale.com/f/serve> and turn Serve on, or follow
   the link the next command prints if Serve isn't on yet.
3. Run:

   ```bash
   tailscale serve --bg --https=443 http://127.0.0.1:3000
   tailscale serve status   # expect: https://eight-pod.<tailnet>.ts.net | -- / proxy http://127.0.0.1:3000
   ```

4. Get the full hostname:

   ```bash
   tailscale status --json | grep DNSName
   ```

   Use the line that starts with `eight-pod`, without the trailing dot.

If the app fails with an ACME error the first time you open it, wait a few
seconds and try again.

## 4. Allow the Tailscale address in Nightstand

Skip this step for now. Come back only if step 7 gives a 403 or the app loads
without live data. Since 3.7.0 Nightstand accepts a Tailscale `.ts.net`
address when it is the name you used to reach the Pod, so this should not be
needed, but I haven't tried it over Tailscale.

This puts the address in `ALLOWED_ORIGIN`, which holds one exact extra
address and isn't a login:

- It restarts Nightstand, so run it while the bed is empty and no alarm is
  due.
- Run it once. To fix a wrong host, edit that line in the service file,
  because each run of `sed` adds another.

```bash
# Replace with the hostname from step 3
TS_HOST="eight-pod.<your-tailnet>.ts.net"
sed -i "/^Environment=NODE_ENV=production/a Environment=ALLOWED_ORIGIN=https://${TS_HOST}" /etc/systemd/system/free-sleep.service
grep ALLOWED_ORIGIN /etc/systemd/system/free-sleep.service   # expect one line
systemctl daemon-reload
systemctl restart free-sleep
```

In-app updates keep this setting. If you rerun the installer from
[installation step 13](../INSTALLATION.md#13-install-the-nightstand-server),
repeat this step.

## 5. Turn the firewall back on

The firewall script adds Tailscale's exceptions only if Tailscale is running
when it runs. Check that `tailscale status` works, then:

```bash
sh /usr/local/lib/nightstand/live/scripts/block_internet_access.sh
```

It should print `tailscaled active: allowing its control-plane/DERP/STUN egress`.
If it says `tailscaled inactive`, start Tailscale and run it again.

With Tailscale running, the rules (`iptables -L OUTPUT -n -v`) also allow:

| Traffic | What it is for |
| --- | --- |
| Everything on `tailscale0` | The connection to your phone |
| Outbound DNS (port 53) to any host | Name lookups |
| Outbound UDP to any host | Direct WireGuard connections and STUN |
| Outbound TCP 443 to any host | Tailscale's servers and relays |

- These exceptions are broad: the Pod can reach any HTTPS server, though
  Eight Sleep's update hosts
  [stay blocked](../INSTALLATION.md#keeping-eight-sleep-updates-out) in
  `/etc/hosts`.
- They stay until the firewall is applied again, even if Tailscale stops. To
  remove them, stop Tailscale and rerun the script.

## 6. Use the Pod from your phone

1. Install Tailscale on your phone
   ([App Store](https://apps.apple.com/us/app/tailscale/id1470499037) or
   [Play Store](https://play.google.com/store/apps/details?id=com.tailscale.ipn))
   and sign in to the same account.
2. Open `https://eight-pod.<tailnet>.ts.net` in the phone's browser.
3. Add it to your home screen as in
   [installation step 16](../INSTALLATION.md#16-save-the-web-app-to-your-home-screen).
4. Leave Tailscale on. Unless you set up an exit node, only traffic to your
   tailnet goes through it.

## 7. Check it works

From a phone with Wi-Fi off, or another device away from your home Wi-Fi:

- `https://eight-pod.<tailnet>.ts.net` should load the app with live data.
- On the Pod, `tailscale status` should list the Pod and your phone. Both
  `direct` and relayed work.

To check that it survives a restart:

1. While the bed is empty, run this on your computer:

   ```bash
   ssh -p 8822 root@<POD_IP> reboot
   ```

2. After a few minutes, test again from your phone. The app should load
   without logging in again. That shows only that the server answered, not
   that heating, cooling or alarms work.

## Removing Tailscale

I haven't run these commands on a Pod yet.

1. From a local connection, while the bed is empty, run this. The `sed` line
   does nothing if you skipped step 4.

   ```bash
   systemctl disable --now tailscaled
   sed -i '/^Environment=ALLOWED_ORIGIN=/d' /etc/systemd/system/free-sleep.service
   systemctl daemon-reload
   systemctl restart free-sleep
   sh /usr/local/lib/nightstand/live/scripts/block_internet_access.sh
   ```

   The last command should print `tailscaled inactive`.
2. Remove the Pod from your tailnet in the Tailscale admin console.

The files from step 1 can stay or be deleted.
