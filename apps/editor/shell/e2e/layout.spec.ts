// The editor's layout, in every build and both placements of the editor:
// the query box above the viewers, input and output side by side over
// 1100 px with the header's "Layout" switch, stacked at 1100 px and under,
// where the switch is hidden. Side by side, both viewers' rows start level.
// Tab goes from the query box to the input viewer, and a one-line error
// under the box doesn't move the viewers.
import type { Locator, Page } from '@playwright/test';
import { dropText } from './drop.ts';
import { expect, test } from './fixtures.ts';

const PAGES = [
  { name: 'Isoloop, editor in an isolate', path: './' },
  { name: 'Isoloop, editor on the main thread', path: './?editor=main' },
  { name: 'Native', path: './native/' },
  { name: 'Native + worker', path: './native-workers/' },
] as const;

const TEXT = Array.from({ length: 50 }, (_, i) => JSON.stringify({ n: i + 1, level: 'info' })).join(
  '\n',
);

const port = (page: Page, viewer: 'input' | 'output'): Locator =>
  page.locator(`[data-viewer="${viewer}"] .viewer-port`);
const layoutSwitch = (page: Page): Locator => page.getByRole('group', { name: 'Layout' });

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  await dropText(page, TEXT);
  await expect(
    page.locator('[data-viewer="output"] .viewer-row[data-line="1"] .viewer-text'),
  ).toContainText('"n":1,');
}

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error('not laid out');
  return b;
}

async function boxes(page: Page) {
  return {
    query: await box(page.getByRole('textbox', { name: 'Query' })),
    input: await box(port(page, 'input')),
    output: await box(port(page, 'output')),
  };
}

for (const { name, path } of PAGES) {
  test(`${name}: side by side over 1100 px, stacked with the switch`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, path);
    const side = layoutSwitch(page).getByRole('button', { name: 'Side by side' });
    const stacked = layoutSwitch(page).getByRole('button', { name: 'Stacked' });
    await expect(side).toHaveAttribute('aria-pressed', 'true');
    await expect(stacked).toHaveAttribute('aria-pressed', 'false');

    let b = await boxes(page);
    expect(b.query.y).toBeLessThan(b.input.y);
    expect(b.output.y).toBe(b.input.y);
    expect(b.output.x).toBeGreaterThan(b.input.x + b.input.width);

    await stacked.click();
    await expect(stacked).toHaveAttribute('aria-pressed', 'true');
    await expect(side).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await boxes(page)).output.y).toBeGreaterThan(b.input.y);
    b = await boxes(page);
    expect(b.output.x).toBe(b.input.x);
    expect(b.output.y).toBeGreaterThanOrEqual(b.input.y + b.input.height);

    await side.click();
    await expect.poll(async () => (await boxes(page)).output.y).toBe(b.input.y);
  });

  test(`${name}: stacked at 1100 px, with no switch`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await open(page, path);
    await expect(layoutSwitch(page)).toBeHidden();
    const b = await boxes(page);
    expect(b.query.y).toBeLessThan(b.input.y);
    expect(b.output.x).toBe(b.input.x);
    expect(b.output.y).toBeGreaterThanOrEqual(b.input.y + b.input.height);
  });
}

for (const { name, path } of PAGES.slice(0, 2))
  test(`${name}: Tab goes from the query box to the input, and an error doesn't move it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, path);
    const query = page.getByRole('textbox', { name: 'Query' });
    await query.focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('region', { name: 'Input lines' })).toBeFocused();

    const before = (await boxes(page)).input.y;
    await query.fill('level=error | bogus');
    await expect(page.locator('.query-error')).toBeVisible();
    expect((await boxes(page)).input.y).toBe(before);
  });

// A file name has no break points: 400 characters with no spaces must wrap in
// the Files region, not widen the page (web#460).
const LONG_NAME = `${'z'.repeat(400)}.ndjson`;
for (const { name, path } of PAGES)
  for (const width of [360, 1100])
    test(`${name}: a long file name with no spaces keeps the page ${width} px wide`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
        'data-engine',
        'ready',
      );
      await dropText(page, TEXT, LONG_NAME);
      await expect(page.locator('[data-current]')).toContainText(LONG_NAME);
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll).toBeLessThanOrEqual(client);
      const region = await box(page.getByRole('region', { name: 'Files' }));
      expect(region.x + region.width).toBeLessThanOrEqual(client);
    });

// A stored file's button names it too: 200 characters with no spaces must wrap
// inside the window as well (web#460).
const STORED_NAME = `${'y'.repeat(200)}.ndjson`;
for (const { name, path } of PAGES)
  for (const width of [360, 1100])
    test(`${name}: a stored file with a long name keeps its button in a ${width} px window`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
        'data-engine',
        'ready',
      );
      await page.evaluate(async (fileName) => {
        const root = await navigator.storage.getDirectory();
        const editor = await root.getDirectoryHandle('editor', { create: true });
        const dir = await editor.getDirectoryHandle('files', { create: true });
        const writer = await (await dir.getFileHandle(fileName, { create: true })).createWritable();
        await writer.write('{"n":1}\n');
        await writer.close();
      }, STORED_NAME);
      await page.reload();
      const stored = page.locator('.stored-files').getByRole('button', { name: STORED_NAME });
      await expect(stored).toBeVisible();
      const b = await box(stored);
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll).toBeLessThanOrEqual(client);
      expect(b.x + b.width).toBeLessThanOrEqual(client);
    });
