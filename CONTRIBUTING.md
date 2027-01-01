# Contributing

Issues and pull requests are welcome.

Nightstand is a personal fork of
[jmew/free-sleep](https://github.com/jmew/free-sleep), which builds on
[throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep). I
maintain it for my own Pod and merge fixes that help others, but there is no
roadmap and a feature request may not be picked up. For the broader project,
contribute to either of those.

**Send a change:** [setup](#setup) ·
[checks](#before-a-pull-request) ·
[tests](#tests) ·
[try it on a Pod](#running-your-changes-on-a-pod) ·
[commit style](#commit-style) ·
[credit](#credit-for-ported-work) ·
[which doc to read](#which-doc-to-read)

**Rules for some changes:** [optional features](#optional-features) ·
[database migrations](#database-migrations)

**Releases:** [versioning](#versioning) ·
[cadence and promotion](#release-cadence-and-promotion)

## Setup

Use the Node version in `.nvmrc` (Volta users get the version pinned in
`server/package.json`). Install both packages; the app imports schema files
from `server/src`, so it needs the server's dependencies too:

```
(cd server && npm ci && npm run generate)
(cd app && npm ci)
```

- `npm run generate` builds the Prisma client, which the server's build and
  tests need.
- The server tests also run the Python tests in `scripts/tests/`, so
  `python3` must be on your path.

To see the app without a Pod, use its
[demo mode](app/README_APP.md#without-a-pod-demo-mode). To run the server,
see [server/README_SERVER.md](server/README_SERVER.md#on-your-computer).

Read [docs/EIGHT_SLEEP_PROTOCOL.md](docs/EIGHT_SLEEP_PROTOCOL.md) before
changing anything that talks to the hardware.

## Before a pull request

Open pull requests against `dev`. `main` moves
[only at a release](#release-cadence-and-promotion).

Typecheck, lint and test both packages. From the repository root:

```
(cd server && npx tsc --noEmit && npm run lint && npm test)
(cd app && npx tsc -b && npm run lint && npm test)
```

CI also runs these; run them locally when your change touches that area:

- Biometrics (CI runs Python 3.9 and 3.10):
  `pip install -r scripts/python/requirements.txt pytest`, then
  `python -m pytest biometrics/__tests__/`
- End-to-end tests against the demo build:
  `cd app && npx playwright install chromium webkit && npm run build:demo && npx playwright test`
- `shellcheck -S error scripts/*.sh scripts/migrate/*.sh ops/*.sh`

### Built files

The Pod runs prebuilt code, so `server/dist/` and `server/public/` (the app's
build output) are committed. They must match the source on `main`. On `dev`
they may lag; rebuild once at the end of a batch, not after every change.

1. Run `npm ci`, then `npm run build:pr`, in both `server/` and `app/`.
2. Run `scripts/check-bundles.sh`, and remove the unused old output it lists.

`ops/deploy.sh` refuses bundles older than the source. CI rebuilds from a
clean `npm ci` and fails on `main`, and on pull requests into `main`, if the
result differs from what is committed; on `dev` it only notes it.

## Tests

New and changed code comes with tests for its logic.

| Code | Tools | Where |
| --- | --- | --- |
| Server | `node:test` | Next to the code (`server/src/**/*.test.ts`) |
| App | Vitest with jsdom, Testing Library and MSW | Next to the component or page, as `*.test.tsx` |
| Biometrics | pytest | `biometrics/__tests__/` |
| Shell scripts | `node:test`, against throwaway copies with the Pod's commands replaced | `server/src` |
| Python helpers in `scripts/` | `unittest` | `scripts/tests/` |

- A change to a component or page comes with a test that renders it against
  the mock data using `renderWithProviders` or `renderApp`
  ([app/src/test/README.md](app/src/test/README.md)).
- When a change is hard to test directly (shell scripts, UI wiring), move the
  logic into a plain module and test that, or at least test its invariants.
  `server/src/updaterScripts.test.ts` shows the pattern.

## Running your changes on a Pod

The in-app updater installs published releases only. For your own changes, read
[Development deployment](ops/ANTIBRICK.md#development-deployment) first, and
deploy only while the bed is idle:

| | `ops/deploy.sh` | `scripts/deploy-dev.sh` |
| --- | --- | --- |
| Use it for | Deploying a commit over the LAN | The faster loop while you work |
| Sends | The committed `HEAD` of your clone | A local build, only files whose content changed since the last deploy |
| Backup, health check and automatic rollback | Yes ([details](ops/ANTIBRICK.md#what-is-backed-up-and-checked)) | **No backup or rollback** |
| Options | `--check` runs the preflight checks without deploying | Set `POD_HOST` to your Pod's address; the script header lists the others |

- Root runs scripts only from root-owned copies, so a change under `scripts/`
  that `scripts/deploy-dev.sh` copies doesn't run as root until
  `ops/deploy.sh` (or an install) publishes it.
- `scripts/deploy-dev.sh` installs no systemd units or sudoers rules, and
  neither script turns on the hardware watchdog. The one-time steps are in
  [server/README_SERVER.md](server/README_SERVER.md#units-a-deploy-does-not-install).
- You can also
  [hot-reload server code on the Pod](server/README_SERVER.md#hot-reloading-on-the-pod).

## Commit style

Conventional Commits, matching the existing history:

```
type(scope): subject
```

- Types: `feat`, `fix`, `ui`, `docs`, `build`, `ops`, `ci`, `refactor`,
  `chore`, `test`.
- Scope is optional. Common ones are `app`, `server`, `biometrics`, `ops`
  and `install`.
- The subject is lowercase and imperative, with no trailing period.
- No trailers. The body explains why the change is needed, not only what it
  does.
- Before pushing, fold small follow-ups (a lint fix, a test tweak) into their
  commit with `git commit --fixup <commit>` and `git rebase -i --autosquash`.
  Pushed commits are not rewritten.

## Credit for ported work

Much of this code comes from other forks of free-sleep. Credit goes where the
work came from:

- A commit taken whole is applied with `git cherry-pick -x <commit>`, so its
  author stays the git author and the commit records its source. Cite the
  commit in the fork where it was first made, not a copy. Keep its message;
  make any changes in a separate commit of your own.
- Never write a `(cherry picked from commit ...)` line by hand.
- Work adapted from another fork, or part of a commit, goes in your own
  commit, whose body names the source: the fork and commit, or the pull
  request, and its author's GitHub handle.
- The changelog entry for ported work says where it came from, for example
  "Adapted from
  [EpicPi's pull request 51 to throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep/pull/51)."
  Reports and ideas are credited by handle the same way.
- A merged pull request's changelog line ends with "By @handle." for its
  author. `scripts/release_notes.py` refuses to print a release's notes
  while a pull request author has no credit by handle in its section, and
  lists any other outside commits to check by hand.

## AI-assisted contributions

Contributions written with AI tools are welcome and reviewed like any other.
Point your tool at [AGENTS.md](AGENTS.md) first.

If you open the pull request, you are its author: you have read and tested it,
and you answer review feedback and any problems it causes. Mentioning AI use
in the pull request helps me review hardware-facing changes but does not
affect acceptance.

## Which doc to read

| For | Read |
| --- | --- |
| A map of the code, with hardware cautions | [AGENTS.md](AGENTS.md) |
| Anything that talks to the hardware (read it first) | [docs/EIGHT_SLEEP_PROTOCOL.md](docs/EIGHT_SLEEP_PROTOCOL.md) |
| Running the server locally or on a Pod, and how it is organized | [server/README_SERVER.md](server/README_SERVER.md) |
| Every route | [server/API.md](server/API.md) |
| The app's dev server and demo mode | [app/README_APP.md](app/README_APP.md) |
| The Python code | [biometrics/DEVELOPER.md](biometrics/DEVELOPER.md) |
| The Python code's numeric constants, and why each has its value | [docs/CALIBRATION.md](docs/CALIBRATION.md) |
| The tests, what CI runs, what has been tried on a real Pod and what is not tested | [docs/TESTING.md](docs/TESTING.md) |
| The release steps and the upstream switch publication gate | [docs/RELEASING.md](docs/RELEASING.md) |

## Optional features

Anything a user might reasonably want off ships behind a feature flag:

- A key in `defaultFeatures` in `server/src/db/settingsSchema.ts`, with a
  default that keeps existing Pods behaving as they did.
- A row in the Features group of Settings
  (`app/src/pages/SettingsPage/FeaturesSection/FeaturesSection.tsx`), or no
  row for a flag only API clients use. `sleepScore` is one: the app no longer
  shows the score, and the flag still turns its routes on and off.
- An entry in `server/src/features/featuresManifest.ts`, whose tests fail if a
  settings feature key has no entry.
- Always-on work also gets a manifest entry, with `flag: null` and the reason
  in `rationale`.

Manifest ids are never renamed, since `releases.json` lists them. New
settings keys are merged into stored settings at startup (see
`server/src/db/settings.ts`), so they need no migration.

## Database migrations

Downgrades and rollbacks never reverse a Prisma migration: the older server
runs against the newer schema. So migrations must be additive.

- Never drop or rename a column or table that an older, still-installable
  release reads.
- Use one `BEGIN; ... COMMIT;` transaction in each new SQLite migration.
- Never edit a shipped migration: tests pin its checksum.
- Before release, test an upgrade and an older reader against a copy of the
  resulting database.

The compatibility check decides what a migration may do:

| Allowed | Refused |
| --- | --- |
| New tables | Other drops |
| Non-unique indexes | Renames |
| Additive columns; a required column on an existing table needs a non-null default | New constraints on existing tables |
| Dropping a non-unique `_idx` index that duplicates a unique one, since older code reads the same rows through the unique index | Table rebuilds |

## Versioning

Semver, `MAJOR.MINOR.PATCH`, always with all three parts, set in one place:
`server/src/serverInfo.json`.

- PATCH: a bug fix or internal change with no new behavior.
- MINOR: a new user-facing feature that is backward compatible.
- MAJOR: a breaking change to data schemas, the API, or on-Pod configuration
  that needs manual attention when deploying.

Versions started at 3.0.0 when Nightstand split from jmew's fork, which was
then at 2.1.4. `upstreamBase` in the same file records the original-project release
this build is based on; change it only when a build moves to a newer base.

Every release is also tagged in git as `v<version>` (for example `v3.2.0`)
and recorded in `releases.json` at the repository root, with a `channel` of
`stable` or `beta` and a `kind` of `bundle` (`agent` is an older value the
app still accepts; no release uses it).

## Release cadence and promotion

1. Work lands on `dev`, with notes under a `## [Unreleased]` heading in
   `CHANGELOG.md`.
2. I cut a release when a coherent set of user-facing work is ready, not after
   every change.
3. At release that heading becomes the version, `main` is fast-forwarded to
   `dev`, and the release commit is tagged. The steps are in
   [docs/RELEASING.md](docs/RELEASING.md#release-ritual).
4. Every release starts on `beta` and runs on my own Pod 5 before I move it to
   `stable`, with no fixed waiting period. The one exception: a trivial or
   documentation-only release can start on `stable`.
5. `scripts/promote_release.sh <version>` changes one entry's channel in
   `releases.json` and prints the matching `gh release edit` command to run.

A change aimed at a model I don't own is confirmed by an owner of that model,
or its changelog entry says it is not confirmed.

Beta and stable are not branches: each release's channel is a field in
`releases.json`. `main` always matches the newest release. What reads it:

- Installed Pods, the app and the installer read `releases.json` from `main`.
- The installer and current updaters download the chosen release's tag.
- The fork switch tool, and updaters from 3.3.0 and earlier, download `main`
  itself.

## Publishing an upstream switch target

Never part of an ordinary release. The procedure and its gate are in
[docs/RELEASING.md](docs/RELEASING.md#publishing-an-upstream-switch-target).
