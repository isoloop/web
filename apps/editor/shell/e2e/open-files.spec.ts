// Opening files from the page (M9 A6): pick or drop a file, generate one in
// the generator isolate, reopen a stored one after a reload, clear them, and
// the sweep of output left by closed tabs (decision 77). The last spec runs
// WebKit in a temporary session, which has no OPFS (decision 28): the
// generator writes to memory and the stored files are hidden.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const ndjson = (lines: number): string =>
  Array.from({ length: lines }, (_, i) => JSON.stringify({ i, level: 'info' })).join('\n') + '\n';

const status = (page: Page) => page.getByRole('status').locator('[data-engine]');
const files = (page: Page) => page.getByRole('region', { name: 'Files' });

async function openPage(page: Page): Promise<void> {
  await page.goto('./');
  await expect(status(page)).toHaveAttribute('data-engine', 'ready');
}

test('opens a picked file and parses it', async ({ page }) => {
  await openPage(page);
  await files(page)
    .locator('input[type=file]')
    .setInputFiles({
      name: 'picked.ndjson',
      mimeType: 'application/x-ndjson',
      buffer: Buffer.from(ndjson(500)),
    });
  await expect(status(page)).toHaveText('500 lines, 100% parsed');
  await expect(files(page).locator('[data-current]')).toContainText('Open: picked.ndjson');
  await expect(files(page).locator('[data-current]')).toContainText('a reload loses it');
});

test('opens a dropped file and parses it', async ({ page }) => {
  await openPage(page);
  const drop = await page.evaluateHandle((text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], 'dropped.ndjson'));
    return data;
  }, ndjson(300));
  await files(page).dispatchEvent('drop', { dataTransfer: drop });
  await expect(status(page)).toHaveText('300 lines, 100% parsed');
  await expect(files(page).locator('[data-current]')).toContainText('Open: dropped.ndjson');
});

test('generates a file to OPFS, and reopens it after a reload', async ({ page }) => {
  await openPage(page);
  await files(page).getByRole('button', { name: 'Generate logs' }).click();
  await expect(status(page)).toHaveText(/lines, 100% parsed$/, { timeout: 30_000 });
  const parsed = await status(page).textContent();
  const stored = files(page).getByRole('button', { name: 'logs-1mib-seed1.ndjson' });
  await expect(stored).toBeVisible();
  await expect(files(page).locator('[data-current]')).not.toContainText('a reload loses it');

  await page.reload();
  await expect(status(page)).toHaveAttribute('data-engine', 'ready');
  await stored.click();
  await expect(status(page)).toHaveText(parsed ?? '');
});

test('keeps a dropped file for later, and reopens it after a reload', async ({ page }) => {
  await openPage(page);
  await files(page)
    .locator('input[type=file]')
    .setInputFiles({
      name: 'mine.ndjson',
      mimeType: 'application/x-ndjson',
      buffer: Buffer.from(ndjson(400)),
    });
  await expect(status(page)).toHaveText('400 lines, 100% parsed');
  await files(page).getByRole('button', { name: 'Keep for later' }).click();
  await expect(files(page).locator('[data-message]')).toHaveText(/^Kept/);
  await expect(files(page).locator('[data-current]')).not.toContainText('a reload loses it');
  await expect(files(page).getByRole('button', { name: 'Keep for later' })).toHaveCount(0);

  await page.reload();
  await expect(status(page)).toHaveAttribute('data-engine', 'ready');
  // Listed by the name it was opened with.
  await files(page).getByRole('button', { name: 'mine.ndjson' }).click();
  await expect(status(page)).toHaveText('400 lines, 100% parsed');
  await expect(files(page).locator('[data-current]')).toContainText('Open: mine.ndjson');
});

test('offers no "keep for later" with the engine on the main thread', async ({ page }) => {
  await page.goto('./?engine=main');
  await expect(status(page)).toHaveAttribute('data-engine', 'ready');
  await files(page)
    .locator('input[type=file]')
    .setInputFiles({
      name: 'main.ndjson',
      mimeType: 'application/x-ndjson',
      buffer: Buffer.from(ndjson(10)),
    });
  await expect(status(page)).toHaveText('10 lines, 100% parsed');
  await expect(files(page).locator('[data-current]')).toContainText('a reload loses it');
  await expect(files(page).getByRole('button', { name: 'Keep for later' })).toHaveCount(0);
});

test('clears stored files, keeping the one open', async ({ page }) => {
  await openPage(page);
  const generate = files(page).getByRole('button', { name: 'Generate logs' });
  await generate.click();
  await expect(status(page)).toHaveText(/100% parsed$/, { timeout: 30_000 });
  await files(page).getByLabel('Seed').fill('2');
  await generate.click();
  await expect(files(page).getByRole('button', { name: 'logs-1mib-seed2.ndjson' })).toBeVisible({
    timeout: 30_000,
  });
  await files(page).getByRole('button', { name: 'Clear stored files' }).click();
  await expect(files(page).locator('[data-message]')).toHaveText(
    /Still open, so kept: logs-1mib-seed2\.ndjson\.$/,
  );
  await expect(files(page).locator('[data-stored]')).toHaveAttribute('data-stored', '1');

  // Once another file is open, the stored one is free to go.
  await files(page)
    .locator('input[type=file]')
    .setInputFiles({
      name: 'x.ndjson',
      mimeType: 'application/x-ndjson',
      buffer: Buffer.from(ndjson(2)),
    });
  await expect(status(page)).toHaveText('2 lines, 100% parsed');
  await files(page).getByRole('button', { name: 'Clear stored files' }).click();
  await expect(files(page).locator('[data-stored]')).toHaveAttribute('data-stored', '0');
});

test('removes the output of closed tabs, and keeps an open tab’s', async ({ page }) => {
  await openPage(page);
  // Another tab holds `open-tab` open, as the shell does for its file.
  const other = await page.context().newPage();
  await openPage(other);
  await other.evaluate(
    () =>
      new Promise<void>((held) => {
        void navigator.locks.request('editor-open:open-tab', () => {
          held();
          return new Promise(() => {});
        });
      }),
  );

  const names = ['closed-tab', 'open-tab'].map((id) => `${encodeURIComponent(id)}.ndjson`);
  await page.evaluate(async (outputs) => {
    const root = await navigator.storage.getDirectory();
    const dir = await (
      await root.getDirectoryHandle('editor', { create: true })
    ).getDirectoryHandle('output', { create: true });
    for (const name of outputs) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- two files
      const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
      // oxlint-disable-next-line eslint/no-await-in-loop -- two files
      await writer.write('{"a":1}\n');
      // oxlint-disable-next-line eslint/no-await-in-loop -- two files
      await writer.close();
    }
  }, names);
  await page.reload();
  await expect(status(page)).toHaveAttribute('data-engine', 'ready');
  const left = async () =>
    page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const dir = await (await root.getDirectoryHandle('editor')).getDirectoryHandle('output');
      const out: string[] = [];
      // values() isn't in the DOM's types.
      const entries = Reflect.apply(Reflect.get(dir, 'values'), dir, []) as AsyncIterable<{
        name: string;
      }>;
      for await (const entry of entries) out.push(entry.name);
      return out.toSorted();
    });
  await expect.poll(left).toEqual(['open-tab.ndjson']);
  await other.close();
});

test('generates to memory in a WebKit temporary session, with no OPFS', async ({
  browserName,
  browser,
  baseURL,
}) => {
  test.skip(browserName !== 'webkit', 'only WebKit’s temporary sessions lack OPFS');
  const context = await browser.newContext(baseURL ? { baseURL } : {});
  const page = await context.newPage();
  await openPage(page);
  // The page found no OPFS: no stored files, and no size past the memory cap.
  await expect(files(page).locator('[data-stored]')).toHaveCount(0);
  await expect(files(page).getByLabel('Size')).toHaveAttribute('data-sizes', '1,10,60');
  await files(page).getByRole('button', { name: 'Generate logs' }).click();
  await expect(status(page)).toHaveText(/lines, 100% parsed$/, { timeout: 30_000 });
  // The file came by handle, not by path: the page says a reload loses it.
  await expect(files(page).locator('[data-current]')).toContainText('a reload loses it');
  // Nowhere to keep it.
  await expect(files(page).getByRole('button', { name: 'Keep for later' })).toHaveCount(0);
  await context.close();
});
