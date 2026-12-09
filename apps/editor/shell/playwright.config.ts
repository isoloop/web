import { defineConfig, devices } from '@playwright/test';
import { PORTS } from './src/remotes.ts';

// The editor, served by scripts/serve.ts: the built shell from `vite preview`
// (with the CSP header) and each remote on its own port, in all three engines.
// WebKit runs in a persistent profile (e2e/fixtures.ts), as decision 28 asks,
// since its temporary sessions have no OPFS. The `-load` projects exist
// because CI runs one per engine for every app; the editor has no timing
// tests yet.
const ENGINES = [
  ['chromium', 'Desktop Chrome'],
  ['firefox', 'Desktop Firefox'],
  ['webkit', 'Desktop Safari'],
] as const;
const shell = `http://localhost:${PORTS.shell}/`;
const shellDev = `http://localhost:${PORTS.shellDev}/`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: shell },
  webServer: [
    {
      command: 'pnpm build && pnpm preview',
      timeout: 180_000,
      url: shell,
      reuseExistingServer: !process.env['CI'],
    },
    // A development build of the shell, for e2e/strict-mode.spec.ts: React
    // runs StrictMode's double effects only in development. Its remotes come
    // from the server above.
    {
      command: `pnpm build:dev && pnpm exec vite preview --configLoader runner --outDir dist-dev --port ${PORTS.shellDev}`,
      timeout: 180_000,
      url: shellDev,
      reuseExistingServer: !process.env['CI'],
    },
  ],
  projects: ENGINES.flatMap(([name, device]) => [
    { name, use: { ...devices[device] } },
    { name: `${name}-load`, use: { ...devices[device] }, testMatch: /^$/ },
  ]),
});
