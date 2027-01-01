# Server notes

The Express server runs on the Pod, listens on port 3000 and serves the REST
API under `/api/`, a WebSocket at `/ws/events`, and the built React app from
`public/`.

**In this file:** [run it on your computer](#on-your-computer) ·
[hot reload on a Pod](#hot-reloading-on-the-pod) ·
[units a deploy does not install](#units-a-deploy-does-not-install) ·
[architecture](#architecture) ·
[changes made on the Pod](#changes-made-on-the-pod)

**Elsewhere:** [every route](./API.md) ·
[scheduling and hardware code](../AGENTS.md) ·
[deploying and recovery](../ops/ANTIBRICK.md)

## Running the server

You need [Volta](https://volta.sh/), which installs the Node version pinned
in `package.json` (currently 24.11.0), or the version in the repository's
`.nvmrc`.

### On your computer

With `ENV="local"` the server doesn't connect to the Pod's Franken socket, so
nothing that talks to the hardware works. For UI work alone, the app's
[demo mode](../app/README_APP.md#without-a-pod-demo-mode) needs no server.

1. Install dependencies:
   ```bash
   cd server
   npm ci
   npm run generate
   ```
2. Edit `.env.local`. Use paths on your computer.
   - `DATA_FOLDER` is an absolute path ending in `/`. The server appends
     `lowdb/` to it. The git-ignored `server/free-sleep-data/` folder works
     for this.
   - `DATABASE_URL` is `file:` followed by the SQLite file path, for example
     `file:<DATA_FOLDER>free-sleep.db`.
3. Create the `lowdb/` folder inside `DATA_FOLDER`; the server doesn't create
   it. With the in-repo folder:
   ```bash
   mkdir -p free-sleep-data/lowdb
   ```
4. Create the SQLite database. The server never applies migrations itself:
   ```bash
   npx dotenv -e .env.local npx prisma migrate deploy
   ```
5. Start the server. nodemon restarts it when a file in `src/` changes:
   ```bash
   npm run dev:local
   ```

After changing `prisma/schema.prisma`, create a migration with
`npm run migrate:local <migration_name>` and follow the migration rules in
[CONTRIBUTING.md](../CONTRIBUTING.md#database-migrations). Checks to run are
in [CONTRIBUTING.md](../CONTRIBUTING.md#before-a-pull-request).

### On the Pod

`scripts/install.sh` installs dependencies, applies database migrations, and
creates the `free-sleep` systemd service, which runs `npm start` (see
[INSTALLATION.md](../INSTALLATION.md)). `npm start` loads `.env.pod`, which
points at `/persistent/free-sleep-data/`, so it only works on a Pod.

### Hot reloading on the Pod

> [!WARNING]
> For an idle test Pod only. There is no backup or rollback step, and
> schedules and alarms stop while the service is stopped.

For committed development deployments use
[ops/deploy.sh](../ops/ANTIBRICK.md); for published releases use the in-app
updater.

`npm run dev` reads `.env.pod`, so it runs on the Pod.

1. SSH into the Pod. Stop the service so it releases port 3000 and the
   `dac.sock` connection, then start the dev server as the `dac` user:
   ```bash
   systemctl stop free-sleep
   su - dac -c "cd /home/dac/free-sleep/server && /home/dac/.volta/bin/npm run dev"

   # When you're done, press Ctrl+C and start the service again:
   systemctl start free-sleep
   ```
   Running as `dac` keeps files under `/persistent/free-sleep-data/` owned by
   the service's user. The `fs-dev-server` shortcut (installed by
   `scripts/add_shortcuts.sh`) runs the first two commands.
2. nodemon restarts the server when `src/` changes on the Pod, so edits have
   to land there. Use an editor that uploads on save, for example VS Code's
   [Remote - SSH](https://code.visualstudio.com/docs/remote/ssh) or a
   JetBrains
   [deployment configuration](https://www.jetbrains.com/help/idea/tutorial-deployment-in-product.html#downloading).
   (`scripts/deploy-dev.sh` is different: it builds on your computer and
   copies `dist/` and `public/` to the Pod.)
3. For the app with hot reload against the same Pod, see
   [app/README_APP.md](../app/README_APP.md#developing).

While the dev server runs, the health check sees the `free-sleep` service
stopped and leaves it alone.

### Units a deploy does not install

`scripts/deploy-dev.sh` copies code, not systemd units or sudoers rules. What
sets them up:

| | Install, update | `ops/deploy.sh` | `scripts/deploy-dev.sh` |
| --- | --- | --- | --- |
| Update, rollback and switch services with their sudoers rules, the Biometrics switch rule, and the health check and network watchdog timers | Yes | Yes | No |
| RAW archive timer | Yes | No | No |
| Hardware watchdog | Yes | No | No |

**Services, rules and timers** come from `scripts/setup_services.sh`. Run
`ops/deploy.sh` once: it publishes the root-owned copy of the scripts and runs
`setup_services.sh` on it. Running the script by hand on the server user's
folder is refused.

**Hardware watchdog:** the fork switch also turns it on, as does
`scripts/setup_watchdog.sh` run by hand
([ops/ANTIBRICK.md](../ops/ANTIBRICK.md#health-check-and-watchdogs)).

**RAW archive timer:** on a Pod that has only had `ops/deploy.sh`, add it by
hand. Its service runs `archive-raw.sh` from the root-owned copy, so only the
units need copying:

```bash
# From your computer, in the repo root:
scp -P 8822 scripts/systemd/free-sleep-archive-raw.{service,timer} root@<POD_IP>:/etc/systemd/system/
ssh -p 8822 root@<POD_IP> 'systemctl daemon-reload \
  && systemctl enable --now free-sleep-archive-raw.timer'
```

- Check: `systemctl status free-sleep-archive-raw.timer` should show
  `active (waiting)` with the next run less than a minute away.
- Undo: `systemctl disable --now free-sleep-archive-raw.timer`.
- The archive is in `/persistent/free-sleep-data/raw-archive/`
  ([what it is for](../biometrics/DEVELOPER.md#where-the-data-comes-from)).

## Architecture

### Entry point (`src/server.ts`)

On start it registers middleware and routes, starts listening, attaches the
WebSocket server, and connects to Franken (skipped when `ENV="local"`).

On `SIGTERM` or `SIGINT` it sends any power-off that was waiting for an alarm,
stops scheduled jobs, disconnects the database, and closes the WebSocket, HTTP
and Franken connections before exiting.

### Routes

Each route group lives in its own folder under `src/routes/` and is
registered in `src/setup/routes.ts`. [API.md](./API.md) has the request and
response formats.

- Device control: `deviceStatus`, `settings`, `schedules`, `rhythms`,
  `execute`, `alarm`, `baseControl`, `jobs`
- Sleep data: `metrics`
- Operations: `serverStatus`, `services`, `logs`, `metricsServer`, `storage`,
  `memory`, `calibration`, `changelog`, `otherSlot`, `rawInMemory`, `update`

`src/setup/middleware.ts` holds the Origin filter, the JSON body checks and
request logging, and `src/setup/errorHandlers.ts` turns errors into responses.

### WebSocket (`src/ws/`, path `/ws/events`)

Each event from `src/events/eventBus.ts` goes to every client.
[API.md](./API.md#websocket-wsevents) lists the channels, the message format
and the heartbeat.

### Franken socket (`src/8sleep/`)

The server talks to the Pod's "Franken" process over `dac.sock`, the Unix
socket the original Pod software in `/home/dac/app/` uses. The server listens
and the firmware connects.

- **Path:** it differs between Pod models and firmware versions. `install.sh`
  detects it and writes it to `/persistent/free-sleep-data/dac_sock_path.txt`.
  Without that file the server reads the firmware's `/opt/eight/bin/frank.sh`,
  then falls back to `/deviceinfo/dac.sock`.
- **Queue:** commands run one at a time. Each is limited to
  `FRANKEN_COMMAND_TIMEOUT_MS` (default 5000). On a timeout the caller
  receives an error and the connection is closed, so the next command opens a
  new one.
- **Missing connection:** a request waits up to 10 seconds for it; scheduled
  power and temperature changes wait until it returns.
- **Monitor:** `FrankenMonitor` reads the device every 2 seconds even with no
  client connected, because the same loop detects tap gestures and watches the
  water tank. Adjustable-base actions triggered by gestures need compatible
  base hardware.

### Job scheduler (`src/jobs/`)

Uses `node-schedule` for power, temperature, alarm, priming, reboot and the
daily analysis jobs, and for Rhythms when they are on. It watches the LowDB
folder and rebuilds the jobs when settings, schedules or `rhythmsDB.json`
change; other files there, such as `servicesDB.json`, never affect the
schedule. [AGENTS.md](../AGENTS.md#scheduling-code) describes both schedule
engines.

### Storage (`src/db/`)

**LowDB**, JSON files in `/persistent/free-sleep-data/lowdb/`, for
configuration:

- `schedulesDB.json`: the weekly schedule
- `settingsDB.json`: settings
- `servicesDB.json`: the Biometrics switch and job status
- `rhythmsDB.json`: Rhythms, once they have been turned on

The first three are validated with `zod` and written with defaults on startup
if missing.

**Files in the data folder:**

- `alarm-ledger.json`: alarms that were due, for missed-alarm reports
- `rhythms-history.jsonl`: one line per finished Smart Schedule sleep, kept 90
  days
- `rhythms-changes.jsonl`: notes for Suggestions
- `side-swaps.json`: when the sides were swapped

**SQLite through Prisma**, at `/persistent/free-sleep-data/free-sleep.db`, for
sensor data and calibration:

- Tables: `vitals`, `movement`, `sleep_records`, `calibration_profiles`,
  `calibration_runs`, `analysis_runs`, `water_level_events`,
  `vitals_summaries` and `temperature_log` (see `prisma/schema.prisma`).
- The server does not apply migrations. `scripts/install.sh` applies them on
  install, and `scripts/update.sh` runs `prisma migrate deploy` during an
  update when any are pending (with retries; skipped on a downgrade).
  `/api/serverStatus` lists migrations that have not been applied.
- Read helpers: `loadSleepRecords.ts` and `movement.ts`. The vitals route
  queries Prisma directly.

### Other folders and files

| Path | What it is |
| --- | --- |
| `src/agent/` | The file list for the updater overlay for stock installs (not used at runtime) |
| `src/events/` | The in-process event bus |
| `src/metrics/` | In-process metrics |
| `src/features/` | The feature manifest, and the New sleep tracking switch |
| `src/config.ts` | Reads `DATA_FOLDER` and `ENV` and finds `dac.sock` |
| `src/logger.ts` | The Winston logger |
| `src/serverInfo.json` | The version, branch and upstream base |
| `src/serverStatus.ts` | The health state `/api/serverStatus` reports |
| `prisma/` | `schema.prisma`, `shipped-migrations.json` (checksums of released migrations) and `migrations/` |
| `dist/` | The compiled server (tsc), committed and run by `npm start` |
| `public/` | The built React app, served as static files |
| `free-sleep-data/` | The git-ignored local `DATA_FOLDER`, mirroring `/persistent/free-sleep-data/` |
| `.env.pod` | The Pod environment (used by `npm start` and `npm run dev`) |
| `.env.local` | The local environment (used by `npm run dev:local`) |

Tests sit next to the code they cover as `*.test.ts`. The tests for the shell
scripts are at the top of `src/`.

## Changes made on the Pod

Ways to save memory, CPU and disk. 1 to 3 concern the Pod's own system; 1 and
3 are made by hand and can be undone. 4 and 5 are in the repo. The figures were measured on one Pod 5 and
differ by model and firmware.

### 1. Cap journald at 100 MB (frees about 700 MB on `/persistent`)

`/var/log/journal` is a link to `/persistent/journal`, so systemd's logs use
space on the persistent partition with no limit.

```bash
# On the Pod (as root):
sed -i.bak 's/^SystemMaxUse=.*/SystemMaxUse=100M/' /etc/systemd/journald.conf
systemctl restart systemd-journald
journalctl --vacuum-size=100M
```

- Check: `grep '^SystemMaxUse' /etc/systemd/journald.conf`. The `sed` command
  only changes an uncommented `SystemMaxUse=` line.
- Undo: `cp /etc/systemd/journald.conf.bak /etc/systemd/journald.conf && systemctl restart systemd-journald`.

### 2. Leave `Eight.Capybara` running (it makes the quad-tap buzz)

Don't turn `capybara` off to save resources: without it the quad tap gives no
buzz and no error. The firmware buzzes on its own for double and triple taps.

Capybara is Eight Sleep's cloud-telemetry agent. It uses about 180 MB of
memory and 11% CPU, and this server doesn't use its `capybara-dac` socket. If
it has been turned off, turn it back on with
`systemctl enable --now capybara`.

### 3. Run node directly in `free-sleep.service` (frees about 30 MB)

The unit written by `install.sh` starts the server with `npm run start`,
leaving npm and dotenv-cli wrapper processes above the node process that
serves requests. Pointing `ExecStart` at the node binary leaves one process.

`npm start` normally loads `.env.pod`, so the pinned command passes it to node
with `--env-file`; without it the server exits at startup with
`Missing DATA_FOLDER || ENV in env`.

```bash
# On the Pod:
NEW_NODE_PATH=$(sudo -u dac /home/dac/.volta/bin/volta which node)
SVC=/etc/systemd/system/free-sleep.service
cp "$SVC" "${SVC}.bak"
sed -i "s|^ExecStart=.*|ExecStart=${NEW_NODE_PATH} --env-file=.env.pod dist/server.js|" "$SVC"
systemctl daemon-reload
systemctl restart free-sleep
```

- Check: `pstree -p $(systemctl show -p MainPID --value free-sleep)` should
  show a single node process.
- Undo: `cp ${SVC}.bak ${SVC} && systemctl daemon-reload && systemctl restart free-sleep`.
- The pinned path includes the node version, so run the snippet again when the
  version pinned in `package.json` changes.
- Running `scripts/install.sh` again rewrites the unit with `npm run start`,
  removing the change.

### 4. Quieter access logging (in the repo)

Responses that succeed in under 250 ms are logged at `debug` rather than
`info`. The service runs with `NODE_ENV=production`, where the default
`LOG_LEVEL` is `info`, so only responses with status 400 or above and slow
responses are logged. See
[setup/requestLogging.ts](src/setup/requestLogging.ts).

For verbose access logs, set `LOG_LEVEL=debug` in
`/home/dac/free-sleep/server/.env.pod` and restart the service. The next
update replaces that file.

The biometrics services read `LOG_LEVEL` too (`debug`, `info`, `warning` or
`error`; unset means `debug`) for their files under
`/persistent/free-sleep-data/logs/`:

- The jobs the server starts take it from `.env.pod`; the biometrics stream
  takes it from its unit's environment.
- Under systemd they copy only warnings and errors to the journal, since the
  file already has every line.

### 5. Throttled presence-debug log (in the repo)

[`biometric_processor.py`](../biometrics/stream/biometric_processor.py) logs
`[presence-debug]` once a minute per side. `PRESENCE_DEBUG_LOG_INTERVAL_S`
changes the interval.

### Checking the results

```bash
# Available memory:
ssh -p 8822 root@<POD_IP> 'free -h | head -2'

# /persistent usage (journald capped at 100 MB; the RAW archive also lives here):
ssh -p 8822 root@<POD_IP> 'df -h /persistent | tail -1'

# Capybara should still be active (see change 2):
ssh -p 8822 root@<POD_IP> 'systemctl status capybara || true'

# Single-process node:
ssh -p 8822 root@<POD_IP> 'pstree -p $(systemctl show -p MainPID --value free-sleep)'
```
