# Contributing

Nightstand is a personal fork of
[jmew/free-sleep](https://github.com/jmew/free-sleep), which builds on
[throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep). I
maintain it for my own Pod. Issues and pull requests are welcome and I merge
fixes that help others, but there is no roadmap and a feature request may not
be picked up. For the broader project, contribute to
[throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep)
(see its CONTRIBUTING.md) or to
[jmew/free-sleep](https://github.com/jmew/free-sleep).

## Where to start

- Open pull requests against `dev`. `main` moves only at a release (see
  [Release cadence and promotion](#release-cadence-and-promotion)).
- [AGENTS.md](AGENTS.md) maps the code for people and coding agents: layout,
  commands, the scheduling and hardware code, and hardware cautions.
- [server/README_SERVER.md](server/README_SERVER.md) covers running the
  server locally or on a Pod and how it is organized;
  [server/API.md](server/API.md) documents every route.
  [app/README_APP.md](app/README_APP.md) covers the app's dev server,
  including a demo mode that needs no Pod.
- [biometrics/DEVELOPER.md](biometrics/DEVELOPER.md) covers the Python
  code, and [docs/CALIBRATION.md](docs/CALIBRATION.md) lists its numeric
  constants and why each has its value.
- [docs/TESTING.md](docs/TESTING.md) lists the tests, what CI runs, what has
  been tried on a real Pod and what is not tested.
- [docs/RELEASING.md](docs/RELEASING.md) has the release steps and the
  upstream switch publication gate.
- Read [docs/EIGHT_SLEEP_PROTOCOL.md](docs/EIGHT_SLEEP_PROTOCOL.md) before
  changing anything that talks to the hardware.

## AI-assisted contributions

Contributions written with AI tools are welcome and reviewed like any other.
Point your tool at [AGENTS.md](AGENTS.md) first. The person who opens the
pull request is its author: you have read and tested it, and you answer
review feedback and any problems it causes. Mentioning AI use in the pull
request helps me review hardware-facing changes but does not affect acceptance.

## Setup

Use the Node version in `.nvmrc` (Volta users get the version pinned in
`server/package.json`). Install both packages; the app imports schema files
from `server/src`, so it needs the server's dependencies too:

```
(cd server && npm ci && npm run generate)
(cd app && npm ci)
```

`npm run generate` builds the Prisma client, which the server's build and
tests need. The server tests also run the Python tests in `scripts/tests/`,
so `python3` must be on your path.

## Before a pull request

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

The Pod runs prebuilt code, so `server/dist/` and `server/public/` (the app's
build output) are committed. They must match the source on `main`, so a
release rebuilds them as its last step. On `dev` they may lag; rebuild once
at the end of a batch, not after every change. Rebuild from a clean `npm ci`
with `npm run build:pr` in both `server/` and `app/`, then run
`scripts/check-bundles.sh`, which lists old output nothing uses anymore (the
builds don't delete it) so you can remove it. `ops/deploy.sh` refuses
bundles older than the source. CI rebuilds from a clean `npm ci` and fails on
`main`, and on pull requests into `main`, if the result differs from what is
committed; on `dev` it only notes it.

## Tests

New code comes with tests for its logic. Older code with little coverage
gains tests as it is changed.

- Server: `node:test`, next to the code (`server/src/**/*.test.ts`). When the
  key part of a change is hard to test directly (shell scripts, UI wiring),
  move the logic into a plain module and test that, or at least test the
  invariants that would otherwise break unnoticed.
  `server/src/updaterScripts.test.ts` shows the pattern.
- App: Vitest with jsdom, Testing Library and MSW. A change to a component or
  page comes with a colocated `*.test.tsx` that renders it against the mock
  data using `renderWithProviders` or `renderApp`
  ([app/src/test/README.md](app/src/test/README.md)).
- Biometrics: pytest, in `biometrics/__tests__/`.
- Scripts: shell scripts are tested from `server/src` against throwaway
  copies with the Pod's commands replaced, and the Python helpers in
  `scripts/` by `scripts/tests/`.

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

Always-on work also gets a manifest entry, with `flag: null` and the reason in
`rationale`. Manifest ids are never renamed, since `releases.json` lists them.
New settings keys are merged into stored settings at startup (see
`server/src/db/settings.ts`), so they need no migration.

## Running your changes on a Pod

The in-app updater installs published releases only. For your own changes:

- `ops/deploy.sh` deploys the committed `HEAD` of your clone over the LAN,
  with the updater's backup, health check and automatic rollback (see
  [ops/ANTIBRICK.md](ops/ANTIBRICK.md)). `ops/deploy.sh --check` runs the
  preflight checks without deploying.
- `scripts/deploy-dev.sh` is the faster loop: it builds locally and copies
  only files whose content changed since the last deploy. It has no backup or
  rollback. Set `POD_HOST` to your Pod's address; the script header lists the
  other options. Root runs scripts only from root-owned copies, so a change
  under `scripts/` that it copies doesn't run as root until `ops/deploy.sh`
  (or an install) publishes it.

`scripts/deploy-dev.sh` installs no systemd units or sudoers rules, and
neither script turns on the hardware watchdog.
[server/README_SERVER.md](server/README_SERVER.md#units-a-deploy-does-not-install)
lists the one-time steps, and how to hot-reload server code on the Pod.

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

Much of this code comes from other forks of free-sleep, and changes are still
ported from them. Credit goes where the work came from:

- A commit taken whole is applied with `git cherry-pick -x <commit>`, so its
  author stays the git author and the commit records its source. Cite the
  commit in the fork where it was first made, not a copy. Keep its message as
  it is; make any changes, such as wording or formatting, in a separate commit
  of your own.
- Never write a `(cherry picked from commit ...)` line by hand.
- Work adapted from another fork, or part of a commit, goes in your own
  commit, whose body names the source: the fork and commit, or the pull
  request, and its author's GitHub handle.
- The changelog entry for ported work says where it came from, for example
  "Adapted from [EpicPi's pull request 51 to
  throwaway31265/free-sleep](https://github.com/throwaway31265/free-sleep/pull/51)."
  Reports and ideas are credited by handle the same way.
- A merged pull request's changelog line ends with "By @handle." for its
  author. `scripts/release_notes.py` refuses to print a release's notes
  while a pull request author has no credit by handle in its section, and
  lists any other outside commits to check by hand.

## Versioning

Semver, `MAJOR.MINOR.PATCH`, always with all three parts, set in one place:
`server/src/serverInfo.json`.

- PATCH: a bug fix or internal change with no new behavior.
- MINOR: a new user-facing feature that is backward compatible.
- MAJOR: a breaking change to data schemas, the API, or on-Pod configuration
  that needs manual attention when deploying.

The version stream started at 3.0.0 when Nightstand split from jmew's fork,
which was at 2.1.4 on the original project's 2.x line. `upstreamBase` in the
same file records the original-project release this build is based on; change
it only when a build moves to a newer base.

Every release is also recorded in `releases.json` at the repository root,
with a `channel` of `stable` or `beta` and a `kind` of `bundle` (`agent` is
an older value the app still accepts; no release uses it), and tagged in git
as `v<version>` (for example `v3.2.0`).

## Release cadence and promotion

Cut a release when a coherent set of user-facing work is ready, not after
every change; a series of one-commit releases makes the changelog noisy and
the version less meaningful. Work lands on `dev`, with notes under a
`## [Unreleased]` heading in `CHANGELOG.md`. At release that heading becomes
the version, `main` is fast-forwarded to `dev`, and the release commit is
tagged.

`main` moves only at a release, so it always matches the newest release.
Installed Pods, the app and the installer read `releases.json` from `main`,
and the fork switch tool and updaters from 3.3.0 and earlier download `main`
itself. The installer and current updaters download the chosen release's
tag. Beta and stable are not branches: each release's channel is a field in
`releases.json`.

Every release starts on `beta`, which has had less testing, and runs on my
own Pod 5 before I move it to `stable`. There is no fixed waiting period. A change aimed at a model I don't
own is confirmed by an owner of that model, or its changelog entry says it is
not confirmed. `scripts/promote_release.sh <version>` changes one entry's
channel in `releases.json` and prints the matching `gh release edit` command
to run. The one exception: a trivial or documentation-only release can start
on `stable`.

The release steps are in [docs/RELEASING.md](docs/RELEASING.md#release-ritual).

## Database migrations

Downgrades and rollbacks never reverse a Prisma migration: the older server
runs against the newer schema. That works only because migrations are
additive, a standing rule. A new migration must never drop or rename a column
or table that an older, still-installable release reads.

New SQLite migrations must use one `BEGIN; ... COMMIT;` transaction. Never edit a
shipped migration: tests pin its checksum. The compatibility check allows new
tables, non-unique indexes and additive columns; a required column on an
existing table needs a non-null default. It also allows dropping a non-unique
`_idx` index that duplicates a unique one, since older code reads the same
rows through the unique index. Other drops, renames, new constraints on
existing tables and table rebuilds are refused. Before release, test an
upgrade and an older reader against a copy of the resulting database.

The release steps are in [docs/RELEASING.md](docs/RELEASING.md#release-ritual).

## Publishing an upstream switch target

This is a separate step, never part of an ordinary release. The procedure and
its gate are in [docs/RELEASING.md](docs/RELEASING.md#publishing-an-upstream-switch-target).
