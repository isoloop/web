import { defineConfig, devices } from '@playwright/test';
import { PORTS } from './src/remotes.ts';

// The editor, served by scripts/serve.ts: the built shell from `vite preview`
// (with the CSP header) and each remote on its own port, in all three engines.
// The preview serves the three builds (decision 8): the Isoloop build at `/`,
// the native ones at `/native/` and `/native-workers/` (e2e/native.spec.ts).
// WebKit runs in a persistent profile (e2e/fixtures.ts), as decision 28 asks,
// since its temporary sessions have no OPFS. The `-load` projects hold the
// tests that time things under load (`*.load.spec.ts`); CI runs them alone,
// one test at a time, after the rest. The `live` project is the smoke test of
// the deployed copy at LIVE_URL (after each deploy), which needs no server here.
const ENGINES = [
  ['chromium', 'Desktop Chrome'],
  ['firefox', 'Desktop Firefox'],
  ['webkit', 'Desktop Safari'],
] as const;
const shell = `http://localhost:${PORTS.shell}/`;
const LOAD = /\.load\.spec\.ts$/;
const LIVE_SPEC = /live\.spec\.ts$/;
const LIVE = process.env['LIVE_URL'];
// The development build of the shell goes under node_modules, out of git,
// lint and the production build's `dist`.
const DEV_BUILD = `--outDir node_modules/.strict-dist`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: LIVE ?? shell },
  // None for the deployed copy.
  webServer: LIVE
    ? []
    : [
        {
          command: 'pnpm build && pnpm preview',
          timeout: 180_000,
          url: shell,
          reuseExistingServer: !process.env['CI'],
        },
        // A development build of the shell, where StrictMode runs each effect
        // twice, for e2e/strict-mode.spec.ts. Its remotes are the ones above.
        // Vite allows one preview per project unless --bypass-lock is set.
        {
          command: `NODE_ENV=development pnpm exec vite build --configLoader runner ${DEV_BUILD} && pnpm exec vite preview --bypass-lock --configLoader runner ${DEV_BUILD} --port ${PORTS.devShell}`,
          timeout: 180_000,
          url: `http://localhost:${PORTS.devShell}/`,
          reuseExistingServer: !process.env['CI'],
        },
      ],
  projects: [
    ...ENGINES.flatMap(([name, device]) => [
      { name, use: { ...devices[device] }, testIgnore: [LOAD, LIVE_SPEC] },
      { name: `${name}-load`, use: { ...devices[device] }, testMatch: LOAD },
    ]),
    { name: 'live', use: { ...devices['Desktop Chrome'] }, testMatch: LIVE_SPEC },
  ],
});
