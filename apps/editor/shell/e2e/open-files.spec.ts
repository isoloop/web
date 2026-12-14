// Opening files from the page (M9 A6): pick or drop a file, generate one in
// the generator isolate, reopen a stored one after a reload, clear them, and
// the sweep of output left by closed tabs (decision 77). The last spec runs
// WebKit in a temporary session, which has no OPFS (decision 28): the
// generator writes to memory and the stored files are hidden.
import type { Page } from '@playwright/test';
import { PORTS } from '../src/remotes.ts';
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

/** Drops a small file named `name`, made in the page, and waits for the engine to have it, unless `parsed` is false. */
async function dropNamed(page: Page, name: string, parsed = true): Promise<void> {
  const drop = await page.evaluateHandle((fileName) => {
    const data = new DataTransfer();
    data.items.add(new File(['{"level":"info"}\n'.repeat(10)], fileName));
    return data;
  }, name);
  await files(page).dispatchEvent('drop', { dataTransfer: drop });
  if (parsed) await expect(status(page)).toHaveText('10 lines, 100% parsed');
  else await expect(files(page).locator('[data-current]')).toContainText(`Open: ${name}`);
}

test('answers at once when the browser refuses the name to keep a file under', async ({
  page,
  browserName,
}) => {
  // Chromium refuses a backslash in a file name, and WebKit a name past 255
  // bytes; Firefox takes both, and every name a dropped file can have.
  test.skip(browserName === 'firefox', 'Firefox refuses no name a dropped file can have');
  await openPage(page);
  const name = browserName === 'chromium' ? 'a\\b.ndjson' : `${'x'.repeat(300)}.ndjson`;
  await dropNamed(page, name);
  const asked = Date.now();
  await files(page).getByRole('button', { name: 'Keep for later' }).click();
  await expect(files(page).locator('[data-message]')).toHaveText(
    "The file couldn't be kept. If its name is very long or has unusual characters, rename it and try again.",
    { timeout: 10_000 },
  );
  expect(Date.now() - asked).toBeLessThan(10_000);
  // Nothing is left of the copy, and Keep is offered again.
  expect(Object.keys(await storedFiles(page))).toEqual([]);
  await expect(files(page).getByRole('button', { name: 'Keep for later' })).toBeVisible();
});

test('keeps a file with a 213-byte name', async ({ page }) => {
  await openPage(page);
  // With `kept-<id>-`, 255 bytes: the most a name can have.
  const name = `${'y'.repeat(206)}.ndjson`;
  await dropNamed(page, name);
  await files(page).getByRole('button', { name: 'Keep for later' }).click();
  await expect(files(page).locator('[data-message]')).toHaveText(/^Kept/);
  await page.reload();
  await expect(status(page)).toHaveAttribute('data-engine', 'ready');
  await expect(files(page).getByRole('button', { name })).toBeVisible();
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

/**
 * The files in `editor/files/`, by name, with their sizes. A file renamed or
 * removed between the listing and the read is left out: the next poll sees
 * it under its new name.
 */
const storedFiles = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const editor = await root.getDirectoryHandle('editor', { create: true });
    const dir = await editor.getDirectoryHandle('files', { create: true });
    const out: Record<string, number> = {};
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file') continue;
      const size = await entry.getFile().then(
        (file) => file.size,
        () => undefined,
      );
      if (size !== undefined) out[entry.name] = size;
    }
    return out;
  });

/** Polls in `page` until a file in `editor/files/` has a name containing `part`, and some bytes. */
const fileAppears = (page: Page, part: string): Promise<boolean> =>
  page.evaluate(async (wanted) => {
    const root = await navigator.storage.getDirectory();
    const editor = await root.getDirectoryHandle('editor', { create: true });
    const dir = await editor.getDirectoryHandle('files', { create: true });
    const started = performance.now();
    // One look at a time, with a short wait between: the awaits are the point.
    /* oxlint-disable eslint/no-await-in-loop */
    while (performance.now() - started < 20_000) {
      for await (const entry of dir.values())
        if (
          entry.kind === 'file' &&
          entry.name.includes(wanted) &&
          // Renamed or removed since the listing: looked at again next time.
          (await entry.getFile().then(
            (file) => file.size,
            () => 0,
          )) > 0
        )
          return true;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    /* oxlint-enable eslint/no-await-in-loop */
    return false;
  }, part);

/** When the stored file `name` was last written. */
const modifiedAt = (page: Page, name: string): Promise<number> =>
  page.evaluate(async (fileName) => {
    const root = await navigator.storage.getDirectory();
    const dir = await (await root.getDirectoryHandle('editor')).getDirectoryHandle('files');
    return (await (await dir.getFileHandle(fileName)).getFile()).lastModified;
  }, name);

const MIB = 1024 * 1024;

test('leaves no part-written file when the tab closes mid-generation, and makes it whole again', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openPage(page);
  const watcher = await page.context().newPage();
  await openPage(watcher);
  await files(page).getByLabel('Size').selectOption('200');
  await files(page).getByRole('button', { name: 'Generate logs' }).click();
  const seen = await fileAppears(watcher, 'logs-200mib-seed1');
  const refused = (await files(page).locator('[data-message]').allTextContents()).join(' ');
  test.skip(
    !seen && /Not enough storage/.test(refused ?? ''),
    'this profile has no room for 200 MiB',
  );
  expect(seen).toBe(true);
  await page.close();

  // The next tab's start removes what the closed one left half-written.
  const next = await watcher.context().newPage();
  await openPage(next);
  const whole = (size: number | undefined) => size === undefined || size > 200 * MIB - 1_000;
  await expect
    .poll(async () =>
      Object.entries(await storedFiles(next))
        .filter(([name]) => name.includes('200mib'))
        .every(([name, size]) => name === 'logs-200mib-seed1.ndjson' && whole(size)),
    )
    .toBe(true);

  // Asked again, the same size and seed give the whole file.
  await files(next).getByLabel('Size').selectOption('200');
  await files(next).getByRole('button', { name: 'Generate logs' }).click();
  await expect
    .poll(async () => (await storedFiles(next))['logs-200mib-seed1.ndjson'], { timeout: 60_000 })
    .toBeGreaterThan(200 * MIB - 1_000);
});

test('finishes a file when the generator is killed mid-write and restarts', async ({ page }) => {
  test.setTimeout(150_000);
  await openPage(page);
  await files(page).getByLabel('Size').selectOption('200');
  await files(page).getByRole('button', { name: 'Generate logs' }).click();
  const seen = await fileAppears(page, 'logs-200mib-seed1');
  const refused = (await files(page).locator('[data-message]').allTextContents()).join(' ');
  test.skip(
    !seen && /Not enough storage/.test(refused ?? ''),
    'this profile has no room for 200 MiB',
  );
  expect(seen).toBe(true);
  await page.evaluate(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: { inspect(): { kill(id: string): Promise<void> } };
    };
    return kernel.inspect().kill('generator-1');
  });
  // The restart opens the part again, once the killed worker lets go of it,
  // and writes the whole file.
  await expect(files(page).locator('[data-current]')).toContainText('logs-200mib-seed1.ndjson', {
    timeout: 120_000,
  });
  await expect(files(page).locator('[data-message]')).toHaveCount(0);
  const stored = await storedFiles(page);
  expect(Object.keys(stored).filter((name) => name.includes('200mib'))).toEqual([
    'logs-200mib-seed1.ndjson',
  ]);
  expect(stored['logs-200mib-seed1.ndjson']).toBeGreaterThan(200 * MIB - 1_000);
});

/** Drops a file of about `mib` MiB, made in the page, and waits for the engine to have it. */
async function dropBig(page: Page, mib: number): Promise<void> {
  const drop = await page.evaluateHandle((size) => {
    const line = `${JSON.stringify({ level: 'info', msg: 'x'.repeat(200) })}\n`;
    const chunk = line.repeat(Math.floor((1 << 20) / line.length));
    const data = new DataTransfer();
    data.items.add(
      new File(
        Array.from({ length: size }, () => chunk),
        'big.ndjson',
      ),
    );
    return data;
  }, mib);
  await files(page).dispatchEvent('drop', { dataTransfer: drop });
  await expect(files(page).locator('[data-current]')).toContainText('Open: big.ndjson');
}

test('leaves no part-copied file when the tab closes mid-keep', async ({ page }) => {
  test.setTimeout(90_000);
  await openPage(page);
  const watcher = await page.context().newPage();
  await openPage(watcher);
  await dropBig(page, 60);
  await files(page).getByRole('button', { name: 'Keep for later' }).click();
  const seen = await fileAppears(watcher, 'big.ndjson');
  const said = (await files(page).locator('[data-message]').allTextContents()).join(' ');
  test.skip(!seen && /Not enough storage/.test(said ?? ''), 'this profile has no room for 60 MiB');
  expect(seen).toBe(true);
  await page.close();

  const next = await watcher.context().newPage();
  await openPage(next);
  // Nothing half-copied is left, or listed: only a whole kept file, if the copy finished first.
  await expect
    .poll(async () =>
      Object.entries(await storedFiles(next)).every(
        ([name, size]) => name.startsWith('kept-') && size > 60 * MIB - 2 * MIB,
      ),
    )
    .toBe(true);
  const listed = await files(next).getByRole('button', { name: 'big.ndjson' }).count();
  const kept = Object.keys(await storedFiles(next)).length;
  expect(listed).toBe(kept);
});

test('lists no part-copied file after the engine crashes mid-keep', async ({ page }) => {
  test.setTimeout(90_000);
  await openPage(page);
  await dropBig(page, 60);
  await files(page).getByRole('button', { name: 'Keep for later' }).click();
  const seen = await fileAppears(page, 'big.ndjson');
  const said = (await files(page).locator('[data-message]').allTextContents()).join(' ');
  test.skip(!seen && /Not enough storage/.test(said ?? ''), 'this profile has no room for 60 MiB');
  expect(seen).toBe(true);
  await page.evaluate(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: { inspect(): { kill(id: string): Promise<void> } };
    };
    return kernel.inspect().kill('engine');
  });
  // The page says so at once, rather than waiting out the request, and removes
  // what the copy left; unless the copy finished first.
  await expect(files(page).locator('[data-message]')).toHaveText(
    /The engine stopped while it kept the file|Kept/,
    { timeout: 10_000 },
  );
  await expect(files(page).locator('[data-busy]')).toHaveCount(0);
  expect(
    Object.entries(await storedFiles(page)).every(
      ([name, size]) => name.startsWith('kept-') && size > 60 * MIB - 2 * MIB,
    ),
  ).toBe(true);
  // Whatever the crash left, the reload's start removes it, and nothing half-copied shows.
  await page.reload();
  await expect(status(page)).toHaveAttribute('data-engine', 'ready');
  await expect
    .poll(async () =>
      Object.entries(await storedFiles(page)).every(
        ([name, size]) => name.startsWith('kept-') && size > 60 * MIB - 2 * MIB,
      ),
    )
    .toBe(true);
  await expect(files(page).getByRole('button', { name: 'big.ndjson' })).toHaveCount(
    Object.keys(await storedFiles(page)).length,
  );
});

/** Kills the engine isolate through the E2E hook (src/main.tsx). */
const killEngine = (page: Page): Promise<void> =>
  page.evaluate(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: { inspect(): { kill(id: string): Promise<void> } };
    };
    return kernel.inspect().kill('engine');
  });

test('waits for the engine to start before it keeps a file, then keeps it', async ({ page }) => {
  test.setTimeout(90_000);
  // The engine's remote is slow to load, so the file is open before the engine listens.
  await page.route(`http://localhost:${PORTS.engine}/**`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  });
  await page.goto('./');
  await expect(status(page)).toHaveText('Engine starting');
  await dropNamed(page, 'early.ndjson', false);
  const keep = files(page).getByRole('button', { name: 'Keep for later' });
  await expect(keep).toBeDisabled();
  // Enabled once the engine listens; a click before then would be lost.
  await keep.click({ timeout: 60_000 });
  await expect(files(page).locator('[data-message]')).toHaveText(/^Kept/, { timeout: 10_000 });
  expect(Object.keys(await storedFiles(page))).toEqual([
    expect.stringMatching(/^kept-.+-early\.ndjson$/),
  ]);
});

test('keeps a file when asked again right after the engine crashed mid-keep', async ({ page }) => {
  test.setTimeout(120_000);
  await openPage(page);
  await dropBig(page, 100);
  const keep = files(page).getByRole('button', { name: 'Keep for later' });
  await keep.click();
  const seen = await fileAppears(page, 'big.ndjson');
  const said = (await files(page).locator('[data-message]').allTextContents()).join(' ');
  test.skip(!seen && /Not enough storage/.test(said), 'this profile has no room for 100 MiB');
  expect(seen).toBe(true);
  // The restarted engine's remote is slow to load, so the page is surely
  // asked to keep while the engine is down, however fast the restart.
  await page.route(`http://localhost:${PORTS.engine}/**`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    await route.continue();
  });
  await killEngine(page);
  await expect(files(page).locator('[data-message]')).toHaveText(
    /The engine stopped while it kept the file|Kept/,
    { timeout: 10_000 },
  );
  test.skip(
    ((await files(page).locator('[data-message]').textContent()) ?? '').startsWith('Kept'),
    'the copy finished before the kill',
  );
  // Not while the engine is down: a request then would wait out its timeout.
  await expect(keep).toBeDisabled();
  // At once: the click waits until the restarted engine listens.
  await keep.click({ timeout: 60_000 });
  await expect(files(page).locator('[data-message]')).toHaveText(/^Kept/, { timeout: 30_000 });
  const stored = Object.entries(await storedFiles(page));
  expect(stored).toHaveLength(1);
  expect(stored[0]?.[0]).toMatch(/^kept-.+-big\.ndjson$/);
  expect(stored[0]?.[1]).toBeGreaterThan(100 * MIB - 2 * MIB);
});

test('the generator waits on the finish lock, and keeps a file another tab made meanwhile', async ({
  page,
}) => {
  const name = 'logs-1mib-seed1.ndjson';
  const lock = `editor-generate:${name}`;
  await openPage(page);
  // The page holds the finish lock, as another tab's generator would while it renames.
  await page.evaluate(
    (held) =>
      new Promise<void>((granted) => {
        void navigator.locks.request(held, () => {
          granted();
          return new Promise<void>((release) => Reflect.set(globalThis, 'releaseLock', release));
        });
      }),
    lock,
  );
  await files(page).getByRole('button', { name: 'Generate logs' }).click();
  // The generator's worker asks for it, exclusive, and waits.
  await expect
    .poll(
      () =>
        page.evaluate(async (held) => {
          const { pending = [] } = await navigator.locks.query();
          return pending.filter((l) => l.name === held).map((l) => String(l.mode));
        }, lock),
      { timeout: 20_000 },
    )
    .toEqual(['exclusive']);
  // Meanwhile the other tab's rename lands the file.
  await page.evaluate(async (fileName) => {
    const root = await navigator.storage.getDirectory();
    const dir = await (await root.getDirectoryHandle('editor')).getDirectoryHandle('files');
    const writable = await (await dir.getFileHandle(fileName, { create: true })).createWritable();
    await writable.write('{"first":"tab"}\n');
    await writable.close();
  }, name);
  await page.evaluate(() => {
    const release: unknown = Reflect.get(globalThis, 'releaseLock');
    if (typeof release === 'function') Reflect.apply(release, undefined, []);
  });
  await expect(files(page).locator('[data-current]')).toContainText(`Open: ${name}`, {
    timeout: 30_000,
  });
  // That file stays as it was: the generator's part didn't replace it.
  const text = await page.evaluate(async (fileName) => {
    const root = await navigator.storage.getDirectory();
    const dir = await (await root.getDirectoryHandle('editor')).getDirectoryHandle('files');
    return (await (await dir.getFileHandle(fileName)).getFile()).slice(0, 40).text();
  }, name);
  expect(text).toBe('{"first":"tab"}\n');
});

test('opens the file another tab generated, without writing it again', async ({ page }) => {
  // This tab's list is from before the other tab made the file.
  await openPage(page);
  const first = await page.context().newPage();
  await openPage(first);
  await files(first).getByLabel('Size').selectOption('10');
  await files(first).getByRole('button', { name: 'Generate logs' }).click();
  await expect(status(first)).toHaveText(/100% parsed$/, { timeout: 60_000 });
  const before = (await storedFiles(first))['logs-10mib-seed1.ndjson'];
  const written = await modifiedAt(first, 'logs-10mib-seed1.ndjson');

  await files(page).getByLabel('Size').selectOption('10');
  await files(page).getByRole('button', { name: 'Generate logs' }).click();
  await expect(status(page)).toHaveText(/100% parsed$/, { timeout: 60_000 });

  // The first tab still reads its file: it wasn't truncated and written again.
  const pageOf = await first.evaluate(async () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: {
        request(topic: unknown, value: unknown): Promise<{ lines: string[]; total: number }>;
      };
      topics: Record<string, unknown>;
    };
    return kernel.request(topics['resultsPage'], { of: 'input', from: 0, count: 2 });
  });
  expect(pageOf.lines).toHaveLength(2);
  expect((await storedFiles(first))['logs-10mib-seed1.ndjson']).toBe(before);
  expect(await modifiedAt(first, 'logs-10mib-seed1.ndjson')).toBe(written);
  await first.close();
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
