# Releasing

Only the maintainer needs this. Versioning, cadence and promotion are in
[CONTRIBUTING.md](../CONTRIBUTING.md#release-cadence-and-promotion).

- [Release ritual](#release-ritual): the steps for every release
- [Publishing an upstream switch target](#publishing-an-upstream-switch-target):
  its gate has not passed yet
- The two stages of that gate: [Linux VM checks](#linux-vm-interruption-and-reboot-checks),
  then the [hardware round trip](#hardware-round-trip-checklist)

## Release ritual

1. Push `dev` and wait for CI to pass on that exact commit. Fix any failure on
   `dev` first; a public tag can only be fixed by a new version.
2. Bump the version in `server/src/serverInfo.json`.
3. Pin the SHA-256 checksum of each new migration in
   `server/prisma/shipped-migrations.json`.
4. If `scripts/install.sh` now needs something only this release ships,
   raise its `MIN_INSTALL_VERSION` to this version.
5. Add the release to the top of `releases.json`, shaped like the entry below
   it:
   - `kind`: always `bundle`
   - `version` and `date`
   - `channel`: `beta`, unless there is a reason to ship straight to `stable`
   - `upstreamBase`: the release it was built from
   - `features`: its feature list
   - `treeSha256`: added in step 9
6. Add a matching entry at the top of `CHANGELOG.md`: the `## [Unreleased]`
   notes become `## [<version>] - <date>`.
   - Start it with a one-sentence summary on its own line, which the app
     shows as the release's preview.
   - End it with one line,
     `Checked on: <model>, <what was exercised>, <nights>.`
   - If the test counts in `docs/TESTING.md` have moved by more than about a
     hundred, update them from the last CI run on `dev`.
7. Rebuild both packages from a clean `npm ci` (`npm run build:pr` in
   `server/` and `app/`), remove any files `scripts/check-bundles.sh` lists,
   run it again until it lists nothing, and commit the output.
8. Commit everything together on `dev`. The release commit is the last
   commit before the tag.
9. Run `scripts/release_digest.sh`, which writes the release's checksum
   (`treeSha256`) into `releases.json` and amends the release commit. Then
   fast-forward `main` to `dev` (`git switch main && git merge --ff-only dev`)
   and tag: `git tag -a v<version> -m "..."`.
10. Push both branches and the tag: `git push origin main dev v<version>`.
11. Write `checked.md`, outside the repository: only the bullets
    [below](#what-was-checked), filled in. Preview the notes from the
    repository root with
    `python3 scripts/release_notes.py <version> checked.md`; both arguments
    are required. It prints that version's `CHANGELOG.md` section, then the
    bullets under `### Checked before release`.
12. Create the GitHub Release:
    `gh release create v<version> --title "v<version>" --notes-file <(python3 scripts/release_notes.py <version> checked.md)`.
    - Pass `--prerelease` for a `beta` release.
    - Add `-R LTimothy/nightstand` if `gh` picks the wrong default repository
      (this clone has other forks as remotes).

### What was checked

```markdown
- CI: {link to the run on the tag}, all checks passed.
- Hardware: {model}, firmware {version}, {what was exercised}, {dates}.
- Nights on the maintainer's Pod before stable: {n} (beta releases: not yet).
- Not checked: {models not tested, features not exercised, browsers not run}.
```

### Later changes to a release

- When an entry is corrected, run
  `gh release edit v<version> --notes-file <(...)` with the same script.
- When a `beta` is promoted to `stable` in `releases.json`, also run
  `gh release edit v<version> --prerelease=false` (and `--latest` if it is
  the newest stable release).

## Publishing an upstream switch target

This is a separate step, never part of an ordinary release.

> [!WARNING]
> Both stages of the gate are still pending. Do not publish an
> `upstreamSwitchV2` record or record a validation date until both pass.
> Simulated tests alone do not pass the gate.

The stages, in order:

1. The [Linux VM checks](#linux-vm-interruption-and-reboot-checks) with real
   systemd.
2. An explicitly authorized
   [hardware round trip](#hardware-round-trip-checklist).

After both stages pass:

1. Retain the test record: the Nightstand build, exact upstream artifacts,
   Pod model, firmware, observed sensor format, results and limits.
2. Add a top-level `upstreamSwitchV2` object to `releases.json`:

   | Field | Value |
   | --- | --- |
   | `commit` | The full 40-character tested upstream commit |
   | `version` | The version in that artifact's `server/src/serverInfo.json` |
   | `treeSha256` | The tested tree's SHA-256 digest |
   | `date` | The actual hardware validation date in `YYYY-MM-DD` form, not the release date or a planned test date |

3. Compute the digest from that commit in the upstream repository, with
   Nightstand's helper available locally:

   ```bash
   git -c core.autocrlf=false -c core.eol=lf -c core.attributesFile=/dev/null \
     archive <tested-upstream-commit> |
     python3 -B /path/to/nightstand/scripts/tree_digest.py --tar -
   ```

4. Check that the record names the artifact the gate exercised and that the
   Versions dialog shows its version, commit and validation date. A different
   target needs its own gate.

Leave the legacy `upstreamSwitch` record unchanged, and do not point it at
3.0.x: older installed scripts read it and lack the new transaction
safeguards. The new switch refuses an invalid V2 record instead of falling
back to upstream's `main`.

Until the gate passes, V2 stays unpublished, and the Versions dialog explains
that:

- the legacy pin is the pre-3.0 commit `ca7dc543`,
- the full switch has not been tested on hardware, and
- support for switching to 3.0.x is being prepared.

## Linux VM interruption and reboot checks

There is no real-systemd VM runner yet, so this stage is done by hand.

### Prepare the VM

- Use a disposable Linux VM with systemd as PID 1, root access and a console
  that works without the network.
- Keep it isolated from Pods and the local device network.
- Stage the exact candidate artifact, the Nightstand build and a subsequent
  upstream update locally, with their commits and digests recorded.
- Prepare Node and Python dependencies before disconnecting the network.
- Take a VM snapshot before each case.

Start with the LowDB data in
`scripts/tests/fixtures/switch_lowdb.json` and the cases in
`scripts/tests/test_switch_installation.py`. Run the existing simulations
from the repository root as a prerequisite:

```bash
python3 -B -m unittest discover -s scripts/tests -p test_switch_installation.py
python3 -B -m unittest discover -s scripts/tests -p test_switch_startup.py
python3 -B -m unittest discover -s scripts/tests -p test_switch_services.py
```

These mock systemd and other host operations, even on Linux. They do not test
a real reboot or satisfy the VM gate.

### Adapt the fixtures

- **Layout:** create a `dac` user and the real `/home/dac/` and
  `/persistent/` layout inside the disposable guest. Replace the fixture's
  text-only code, database and Python executables with runnable artifacts, a
  SQLite database and separate permanent Python environments. Preserve
  absent-file cases.
- **Units:** install the generated recovery unit and startup drop-ins with
  `scripts/setup_services.sh`, using `--recovery-only` when installing only
  recovery. Use real operation units named `free-sleep-revert.service`,
  `free-sleep-migrate.service` and `free-sleep-rollback.service`.
  `System.operation()` requires their real `InvocationID`, active state and
  maintenance lock. An ordinary shell or a differently named transient unit is
  not enough.
- **Mocks:** replace `FixtureSystem` and `offline_recover()` mocks with real
  service stops/starts, user permissions, dependency preparation, migrations,
  effective unit inspection and both firewall families.
- **Sensor input:** feed recorded input to a device-free stream and provide a
  loopback server for status and handoff. Keep sustained readiness checks
  active; do not replace them with immediate success. Record which sensor
  processing paths the replay covers.
- **Downloads:** supply staged downloads through guest loopback or a
  guest-only download adapter so the installed upstream updater guard runs
  without external access. Do not fake an update with a successful return
  code.
- **Pause hooks:** add guest-only hooks around journal publication and each
  destructive mutation, based on the fixture's `--kill-fixture` hooks. Signal
  the VM console after the hook is reached and block until termination or
  reboot. Keep the hooks outside shipped code. Persist the case and boundary
  on disk so the console can collect results after reboot.
- **Evidence:** retain journals, snapshots, package hashes, unit definitions,
  service identities, firewall rules and logs across reboot. Compare them
  against the stopped source snapshot, including bytes, absence, ownership
  and modes.

### Run the sequence

Run this from the VM console. Repeat with Biometrics enabled and disabled, and
with both baseline files present, unknown provenance and one baseline absent.

1. **Forward switch, uninterrupted.** Run it to the exact candidate. Check
   the converted settings, isolated upstream environment, updater guard and
   sustained readiness before accepting the committed journal.
2. **Forward switch with pauses.** Restore the VM snapshot and repeat with a
   pause before and after every journal publication and mutation. Include
   stopping writers, baseline quarantine, settings conversion, both tree
   renames, saving and publishing the venv, system reconciliation, validation
   startup, readiness, retained-slot publication and durable commit.
3. **Termination and reboot.** At each pause, test termination and reboot
   separately.
   - For termination, use
     `sudo systemctl kill --kill-whom=all --signal=SIGKILL <operation-unit>`,
     then `sudo systemctl restart free-sleep-recover-switch.service` (the
     recovery unit uses `RemainAfterExit=yes`).
   - Also test killing only the main process with `--kill-whom=main` so
     recovery must stop surviving descendants that hold the lock.
   - For reboot, restore and rerun the case to that pause, then use
     `sudo systemctl reboot`; let the installed boot recovery run without
     invoking it by hand.
   - Also reset the guest from the VM console at representative boundaries to
     test recovery without orderly shutdown or shell traps.
4. **Recovery.**
   - Before commit, require offline restoration of the complete source tree,
     settings, calibration files, environment mapping and system
     configuration. Incompatible writers must not start first.
   - After commit, require only cleanup of the validated target.
   - Repeat recovery to check idempotence.
   - Check that a corrupt journal blocks writers, and that no journal permits
     ordinary startup. Check enabled and active service states separately.
5. **Subsequent upstream update.** From a successful forward switch, run it
   through its installed update unit using the staged artifact.
   - Exercise interruption and reboot during that update, including
     replacement of its rollback slot.
   - Recalibrate using replayed empty-bed input, including
     interruption/reboot while publishing baselines. Require a complete
     calibration set or an explicit unknown provenance status, without silent
     reuse of mixed or incompatible baselines.
   - Edit the weekly schedule and add sleep history. Record the newer
     calibration and updater.
6. **Return and rollback.** Return through the migration operation, then test
   cross-fork rollback in both directions and an ordinary Nightstand
   rollback.
   - Repeat the precommit and postcommit interruption/reboot cases, including
     after activation of companion state and venv publication.
   - A failed return must restore the current upstream installation and its
     newer calibration, updater and data.
   - A failed rollback must restore the installation that was running when it
     began, with its companion state intact.
   - Missing companion state must refuse cross-fork rollback before stopping
     services.
7. **After a successful return.** Check:
   - intervening histories and weekly schedule edits
   - both saved calibration sets and their provenance
   - Rhythms data and fingerprint behavior
   - effective units and executable paths, and that the upstream updater's
     `ExecStart` override is gone
   - firewall closure
   - watchdog configuration. A VM checks configuration only, not hardware
     behavior.

For each case, save these before resetting the snapshot:

- the journal and `journalctl -b` output
- effective units, from `systemctl cat` and `systemctl show`
- active firewall rules, from `iptables-save` and `ip6tables-save`
- package hashes plus `/home/dac/venv`'s resolved path

An HTTP response alone does not establish successful sensor processing.

## Hardware round-trip checklist

> [!CAUTION]
> Run this only with explicit authorization, during the day on an unoccupied
> Pod. Finish the VM gate first. Read
> [EIGHT_SLEEP_PROTOCOL.md](EIGHT_SLEEP_PROTOCOL.md) before hardware work.

1. **Prepare recovery.**
   - Arrange console or SSH access that stays usable after an upstream update.
   - Copy the application, data, calibration and configuration backups off
     the Pod and verify a restore before switching.
   - Record the starting Nightstand build, Pod model, firmware and observed
     sensor format.
2. **Record the baseline on Nightstand.** Exercise both sides' controls,
   scheduled power and temperature changes, and alarm behavior. Record the
   schedules, histories, calibration provenance, effective units, firewall and
   watchdog state. Test Biometrics disabled and enabled as separate cases.
3. **Switch to the exact upstream 3.0.3 candidate artifact.**
   - Check both-side controls, schedules and alarms, including the documented
     conversions.
   - Confirm disabled Biometrics stays disabled.
   - With Biometrics enabled, verify fresh successful sensor processing
     beyond startup, including the readiness window (at least 90 seconds
     uninterrupted runtime within five minutes), unchanged service identity
     and advancing processing records.
4. **Run a subsequent upstream update** and record its exact artifact.
   - Repeat the controls and processing checks.
   - Run empty-bed recalibration, then controlled occupied/unoccupied
     presence checks on each side.
   - Keep the newer upstream calibration, add sleep history and make a weekly
     schedule edit that can be checked after return.
5. **Interrupt the switch and the return.** At representative precommit
   boundaries, test termination and controlled reboot with recovery access
   ready. Include after venv publication on the forward switch, and during
   return after upstream recalibration. Confirm complete source restoration
   before writers restart. Repeat from verified backups, never from an
   unexplained partial state.
6. **Return to Nightstand** through the SSH migration tool.
   - Recheck both-side controls, scheduled power/temperature and alarms,
     disabled and enabled Biometrics, fresh processing and presence.
   - Verify the intervening histories and schedule edits, both saved
     calibration sets and matching provenance, effective units, firewall
     closure and watchdog state.
   - A failed or unexercised check is recorded, not counted as a pass.

### Test record

Keep:

- dates, and exact commits and tree digests for every artifact
- model, firmware, and the observed RAW or NATS format (or legacy `capSense`
  input). Determine format from actual records, not the model name.
- boundary names, termination/reboot method and calibration provenance
- logs, before/after comparisons and results for each step

Record limitations and the actual validation date only after the complete
gate passes.

A Pod 5 RAW pass does not validate NATS or legacy `capSense`. Those need their
own hardware coverage before claiming support; VM replay and simulated tests
do not replace it.
