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

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: shell },
  webServer: {
    // The E2E build exposes the kernel to the specs (src/main.tsx).
    command: 'VITE_EDITOR_E2E=1 pnpm build && pnpm preview',
    timeout: 180_000,
    url: shell,
    reuseExistingServer: !process.env['CI'],
  },
  projects: ENGINES.flatMap(([name, device]) => [
    { name, use: { ...devices[device] } },
    { name: `${name}-load`, use: { ...devices[device] }, testMatch: /^$/ },
  ]),
});
