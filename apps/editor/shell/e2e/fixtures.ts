// The editor's test fixtures. WebKit's pages run in a persistent profile
// (decision 28): its temporary sessions have no OPFS, and the editor's
// specs test that path apart. Chromium and Firefox use Playwright's own
// context. `messages` gathers what the page and every worker it starts print.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, type ConsoleMessage } from '@playwright/test';

export type Printed = { type: string; text: string; from: 'page' | 'worker' };

export const test = base.extend<{ messages: Printed[] }>({
  context: async ({ browserName, playwright, context, baseURL, viewport }, use) => {
    if (browserName !== 'webkit') {
      await use(context);
      return;
    }
    const dir = await mkdtemp(join(tmpdir(), 'editor-webkit-'));
    const persistent = await playwright.webkit.launchPersistentContext(dir, {
      ...(baseURL ? { baseURL } : {}),
      ...(viewport ? { viewport } : {}),
    });
    await use(persistent);
    await persistent.close();
    await rm(dir, { recursive: true, force: true });
  },
  messages: async ({ page }, use) => {
    const messages: Printed[] = [];
    const keep = (from: Printed['from']) => (m: ConsoleMessage) =>
      messages.push({ type: m.type(), text: m.text(), from });
    page.on('console', keep('page'));
    page.on('worker', (w) => w.on('console', keep('worker')));
    page.on('pageerror', (e) => messages.push({ type: 'error', text: e.message, from: 'page' }));
    await use(messages);
  },
});

export { expect } from '@playwright/test';
