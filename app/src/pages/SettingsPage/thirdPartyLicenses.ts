// `file` is served from /licenses. The build copies the ones with a `source`,
// a path from the repo root; the rest come from public/ or Vite itself.
export const THIRD_PARTY_LICENSES: { name: string; license: string; file: string; source?: string }[] = [
  { name: 'npm packages in the app', license: 'MIT, ISC, BSD and others', file: 'npm-packages.txt' },
  { name: 'Geist font', license: 'SIL Open Font License 1.1', file: 'Geist-OFL.txt' },
  { name: 'Roboto font', license: 'SIL Open Font License 1.1', file: 'Roboto-OFL.txt' },
  { name: 'Mock Service Worker', license: 'MIT', file: 'msw-MIT.txt' },
  { name: 'HeartPy', license: 'MIT', file: 'HeartPy.txt', source: 'biometrics/heart/LICENSE-HeartPy.txt' },
  { name: 'nats-py', license: 'Apache License 2.0', file: 'nats-py.txt', source: 'biometrics/vendor/LICENSE-nats-py.txt' },
  { name: 'CPython', license: 'Python Software Foundation License', file: 'CPython.txt', source: 'scripts/python/LICENSE-CPython.txt' },
  { name: 'Expat', license: 'MIT', file: 'Expat.txt', source: 'scripts/python/LICENSE-Expat.txt' },
];
