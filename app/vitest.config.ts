import { defineConfig, configDefaults } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { searchForWorkspaceRoot } from 'vite';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  // Resolves the @api/*, @lib/*, etc aliases from tsconfig.app.json, the same
  // way vite.config.ts does for the app build. Without this, mocks/handlers.ts
  // (imported by src/test/setup.ts) fails to resolve its @api/* imports.
  plugins: [tsconfigPaths()],
  server: { fs: { allow: [
    searchForWorkspaceRoot(process.cwd()),
    fileURLToPath(new URL('../LICENSE.md', import.meta.url)),
    `${fileURLToPath(new URL('../LICENSE.md', import.meta.url))}?raw`,
    fileURLToPath(new URL('../DISCLAIMER.md', import.meta.url)),
    `${fileURLToPath(new URL('../DISCLAIMER.md', import.meta.url))}?raw`,
    fileURLToPath(new URL('../CHANGELOG.md', import.meta.url)),
    `${fileURLToPath(new URL('../CHANGELOG.md', import.meta.url))}?raw`,
  ] } },
  test: {
    environment: 'jsdom',
    globals: false,
    css: false,
    // e2e/ and e2e-live/ hold Playwright specs (a separate test() from
    // @playwright/test), run via `npx playwright test`, not vitest.
    exclude: [...configDefaults.exclude, 'e2e/**', 'e2e-live/**'],
    setupFiles: ['./src/test/setup.ts'],
    // The app skips its WebSocket when VITE_ENV is 'demo' (see
    // src/api/eventStream.ts), so the harness runs on the React Query polling
    // path the mocks feed, with no socket to stub.
    env: { VITE_ENV: 'demo' },
    // Full-app renders (renderApp) mount the lazy route tree, providers, and
    // MUI in jsdom; that cold-start cost can exceed the 5s default on a loaded
    // 2-core CI runner. A generous timeout keeps those integration tests from
    // flaking without hiding a real hang, which still fails at this bound. It
    // must also clear the in-test findAllByText waits (up to 15s each).
    testTimeout: 20000,
  },
});
