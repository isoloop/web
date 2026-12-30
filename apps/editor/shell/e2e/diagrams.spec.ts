// The architecture diagrams (../../architecture/). The site publishes them, and
// this app's own server doesn't have them, so each page is served from here:
// the repo's files as they are, and the pages the site's diagram build makes of
// them (apps/site/build/diagrams.ts), which carry the diagram pages' policy
// (DIAGRAM_CSP).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { uiAssets } from 'ui/vite';
import { buildDiagramFiles, DIAGRAM_CSP, editorDiagrams } from '../../../site/build/diagrams.ts';
import { expect, test } from './fixtures.ts';

declare global {
  interface Window {
    /** What the page's policy refused (watchPolicy). */
    refused?: string[];
  }
}

const DIR = fileURLToPath(new URL('../../architecture/', import.meta.url));
const SET = editorDiagrams(DIR);
const TYPES: Record<string, string> = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
};

/** Serves the pages as the site's build makes them, theme script included. */
async function serveBuilt(page: Page): Promise<void> {
  const theme = uiAssets({ header: true }).theme;
  if (!theme) throw new Error('ui/vite gives no theme script');
  const built = buildDiagramFiles(SET, {
    csp: DIAGRAM_CSP,
    themeSrc: `/${theme.fileName}`,
  });
  const files = new Map([...built, theme].map((f) => [`/${f.fileName}`, f.source]));
  await page.route(
    (url) => files.has(url.pathname),
    (route) => {
      const path = new URL(route.request().url()).pathname;
      const source = files.get(path) ?? '';
      return route.fulfill({
        contentType: TYPES[path.split('.').pop() ?? ''] ?? '',
        body: typeof source === 'string' ? source : Buffer.from(source),
      });
    },
  );
}

/** What the page's policy refused, from before it loads. */
async function watchPolicy(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    window.refused = seen;
    document.addEventListener('securitypolicyviolation', (e) => {
      seen.push(`${e.violatedDirective}: ${e.blockedURI || 'inline'}`);
    });
  });
  return () => page.evaluate(() => window.refused ?? []);
}

// The viewer reads its fonts from a block in the page before any export, so a
// page without that block gives no file (isoloop/web#497). A script the pages
// share fills it; while it's empty, the file has no fonts inside.
test('a diagram exports as an SVG file with its fonts inside', async ({ page, messages }) => {
  await page.route('**/architecture/*', (route) =>
    route.fulfill({ path: DIR + new URL(route.request().url()).pathname.split('/').at(-1) }),
  );
  await page.goto('./architecture/native.html');
  await page.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.locator('[data-format="svg"]').click(),
  ]);
  const svg = await readFile(await download.path(), 'utf8');
  expect(svg).toMatch(/^(<\?xml[^>]*>\s*)?<svg[\s>]/);
  expect(svg).toMatch(/@font-face\s*\{[^}]*url\(["']?data:font\/woff2;base64,/);
  expect(messages.filter((m) => m.type === 'error')).toEqual([]);
});

for (const name of SET.names) {
  test(`${name}, as the site builds it, runs under its policy`, async ({ page, messages }) => {
    await serveBuilt(page);
    const refused = await watchPolicy(page);
    await page.goto(`/${SET.path}${name}.html`);
    await expect(page.locator('.diagram-container svg').first()).toBeVisible();
    // The viewer's flow keyframes, which it would add as a <style> element, and
    // a font from the files the build moved out of the stylesheet.
    await expect.poll(() => page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1);
    await expect
      .poll(() => page.evaluate(() => [...document.fonts].map((f) => f.status)))
      .toContain('loaded');
    expect(await refused()).toEqual([]);
    expect(messages.filter((m) => m.type === 'error')).toEqual([]);
  });
}

// PNG goes through a blob: image the viewer creates; SVG doesn't.
for (const [format, starts] of [
  ['png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['svg', Buffer.from('<')],
] as const) {
  test(`a diagram the site builds exports as ${format} under its policy`, async ({
    page,
    messages,
  }) => {
    await serveBuilt(page);
    const refused = await watchPolicy(page);
    await page.goto(`/${SET.path}native.html`);
    await page.getByRole('button', { name: 'Export' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15_000 }),
      page.locator(`[data-format="${format}"]`).click(),
    ]);
    const file = await readFile(await download.path());
    expect(file.subarray(0, starts.length)).toEqual(starts);
    expect(file.length).toBeGreaterThan(10_000);
    expect(await refused()).toEqual([]);
    expect(messages.filter((m) => m.type === 'error')).toEqual([]);
  });
}
