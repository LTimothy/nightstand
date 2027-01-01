# App documentation

The web app the Pod serves, built with Vite, Material UI, React Query for
server data, and Zustand for a little client state.

[Developing](#developing) · [Building](#building) · [Tests](#tests) ·
[Code layout](#code-layout-src) · [Data flow](#data-flow)

## Developing

Run `npm ci` in `app/` and in `server/`; the app imports some schema files
from `server/src/`, which need the server's dependencies.

### Without a Pod (demo mode)

```bash
VITE_ENV=demo npx vite
```

This runs against mocked data from [Mock Service Worker](https://mswjs.io/)
(`src/mocks/`), with no Pod or server. The
[live demo](https://ltimothy.github.io/nightstand/) is the same build.

### Against a Pod

Start Vite with your Pod's IP address:

```bash
VITE_POD_IP=192.168.1.50 npm run dev
```

- `npm run dev` sets `VITE_ENV=dev`, so API requests and the WebSocket go to
  `http://<VITE_POD_IP>:3000` instead of the page's own origin (see
  [src/api/api.ts](src/api/api.ts)).
- Vite serves on port 5173 on all interfaces, so a phone on the same network
  can load it.
- To change the server at the same time,
  [hot-reload it on the Pod](../server/README_SERVER.md#hot-reloading-on-the-pod).

If the Pod answers `403`, its origin check refused your page's address.
`ALLOWED_ORIGIN` adds one exact origin, for example your Tailscale HTTPS
address. The check is not authentication. The rules are in
[Who can connect](../server/API.md#who-can-connect).

## Building

- `npm run build` (and `npm run build:pr`, which differs only in `VITE_ENV`)
  typechecks and writes the bundle to `../server/public/`, which the server
  serves. [CONTRIBUTING.md](../CONTRIBUTING.md) covers when to rebuild and
  commit it.
- `npm run build:demo` writes the demo build to `app/dist/`.

## Tests

- `npm test` runs the unit and component tests (Vitest). See
  [src/test/README.md](src/test/README.md).
- `e2e/` holds Playwright tests that run against the demo build. Run
  `npx playwright install chromium webkit` once and `npm run build:demo`
  first, then `npx playwright test`.
- `npm run lint` runs ESLint.

## Code layout (`src/`)

- `main.tsx`: entry point. Sets up the providers (React Query, theme, date
  localization, `AppStoreProvider`, router) and renders `AppRoutes`. In demo
  mode it starts the mock service worker first.
- `AppRoutes.tsx`: routes. Each page is lazy-loaded. To add a page, add a
  lazy import and a route here.
- `state/appStore.tsx`: Zustand store with the selected side (saved in
  `localStorage`) and an `isUpdating` flag that controls set while a change
  is in flight. `AppStoreProvider` also opens the app's single WebSocket
  connection and sets the default time zone from settings.
- `api/`: one file per server resource, with its React Query hooks, plus
  `api.ts` (the axios instance) and `eventStream.ts` (the WebSocket client).
  Schemas that must match the server re-export its files, for example
  `server/src/db/settingsSchema.ts`.
- `components/`: shared components, including connection state, sleep charts
  and metric cards. `Layout` renders the current page and the `Navbar`: Bed,
  Schedule, Sleep and Settings.
- `design/`: shared visual building blocks and design tokens.
- `lib/`: plain helper functions (temperature conversion, bed geometry,
  formatting).
- `pages/`: one folder per page, below.
- `mocks/`: request handlers and data for demo mode.
- `test/`: test setup and render helpers.

### Pages

| Page | What it has | Reached from |
| --- | --- | --- |
| `ControlTempPage` | Named bed sides, temperature steppers, a read-only gauge, power controls and upcoming events | Bed |
| `BaseControlPage` | Position controls for compatible adjustable-base hardware | Bed, when a base is configured |
| `SchedulePage` | Rhythms (the default on a new install) or the weekly schedule: power, temperature and alarms, with copy to other days | Schedule |
| `DataPage` | Night and Week views, a nightly summary and detailed metrics | Sleep |
| `SettingsPage` | Four groups (Bed and sides, Features, Software with releases and rollback, Pod and diagnostics), with About and the license in the footer | Settings |
| `StatusPage` | Service health and manual jobs | Settings > Pod and diagnostics |

- The changelog and log components live in `DataPage` too, but logs are
  reached through Settings > Pod and diagnostics.
- `PageContainer.tsx` is the standard wrapper for page content.

Legacy URLs are kept or redirected so saved links still work.

## Data flow

- **React Query** fetches and caches server data. Requests go through the
  axios instance in `api/api.ts`.
- **WebSocket** (`api/eventStream.ts`):
  - A `device-status` message is written directly into the React Query cache.
  - `service-health` and `job-event` messages mark the related queries stale
    so they refetch.
  - While the socket is down, the client reconnects with exponential backoff
    (up to 30 seconds) and each hook falls back to its own polling interval.
- **Zustand** holds the client-only state.

## Error handling

- If device status fails to load, the temperature page shows a "Try again"
  button.
- The server validates schedule saves against the shared Zod schemas (for
  example, temperatures from 55 to 110°F). If a save fails, the schedule page
  keeps your edit so you can try again.

## License

[MIT](../LICENSE.md), with a [disclaimer](../DISCLAIMER.md). Settings > About
and license shows both and the third-party licenses, which
`src/pages/SettingsPage/thirdPartyLicenses.ts` lists.
