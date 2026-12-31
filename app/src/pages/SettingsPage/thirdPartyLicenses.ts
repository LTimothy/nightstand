// `file` is served from /licenses. The build copies the ones with a `source`,
// a path from the repo root; the rest come from public/ or Vite itself.
export const THIRD_PARTY_LICENSES: { name: string; file: string; source?: string }[] = [
  { name: 'npm packages in the app', file: 'npm-packages.txt' },
  { name: 'Geist font', file: 'Geist-OFL.txt' },
  { name: 'Roboto font', file: 'Roboto-OFL.txt' },
  { name: 'Mock Service Worker', file: 'msw-MIT.txt' },
  { name: 'HeartPy', file: 'HeartPy.txt', source: 'biometrics/heart/LICENSE-HeartPy.txt' },
  { name: 'nats-py', file: 'nats-py.txt', source: 'biometrics/vendor/LICENSE-nats-py.txt' },
  { name: 'CPython', file: 'CPython.txt', source: 'scripts/python/LICENSE-CPython.txt' },
  { name: 'Expat', file: 'Expat.txt', source: 'scripts/python/LICENSE-Expat.txt' },
];
