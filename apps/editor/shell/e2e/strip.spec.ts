// The metrics strip, the build links and `?read=` (M9 A7c2, decisions 94, 96
// and 99). In each build a parse completes, the strip shows its figures, and
// the status bar's two build links open the other builds, with none of the
// page's parameters. In the Isoloop build the isolate editor reads
// `parse.stats` with `useWatch`, or with `useTopic` for `?read=topic`, and its
// summary counts the values its reader handed it: above 0, and no more than
// the records the engine published. That upper bound is read through the E2E
// hook: nothing on the built page counts published records, so A7c3, which
// removes the hook, drops this bound with it, and the count's unit tests
// (editor/src/panels/shown.test.ts) stay. Files go through the page's file
// input.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

type Build = 'isoloop' | 'native' | 'native-workers';
const BUILDS: Readonly<Record<Build, { path: string; name: string; title: string }>> = {
  isoloop: { path: './', name: 'Isoloop', title: 'Large-file editor' },
  native: { path: './native/', name: 'Native', title: 'Large-file editor (Native)' },
  'native-workers': {
    path: './native-workers/',
    name: 'Native + worker',
    title: 'Large-file editor (Native + worker)',
  },
};

/** The tab's title: the build's, then the suffix every app here gets (shared/search.ts). */
const tab = (build: Build): string => `${BUILDS[build].title} · Isoloop`;

const ORDER: readonly Build[] = ['isoloop', 'native', 'native-workers'];

const strip = (page: Page): Locator => page.getByRole('complementary', { name: 'Measurements' });
const figure = (page: Page, key: string): Locator => strip(page).locator(`[data-metric="${key}"]`);
const summary = (page: Page): Locator =>
  page.locator('[data-surface="editor"] [data-panel="summary"]');

/** `lines` records, about 30 bytes each. */
const made = (lines: number): string =>
  Array.from({ length: lines }, (_, i) =>
    JSON.stringify({ n: i + 1, level: ['info', 'warn', 'error'][i % 3] }),
  ).join('\n') + '\n';

/** Opens `text` with the page's file input, as a user picking a file. */
async function pick(page: Page, text: string): Promise<number> {
  const buffer = Buffer.from(text);
  await page
    .getByRole('region', { name: 'Files' })
    .locator('input[type=file]')
    .setInputFiles({ name: 'strip.ndjson', mimeType: 'application/x-ndjson', buffer });
  return buffer.byteLength;
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
}

for (const build of ORDER) {
  const { path, name } = BUILDS[build];

  test(`${name}: a parse completes and the strip shows its figures`, async ({ page }) => {
    await open(page, path);
    await expect(page).toHaveTitle(tab(build));
    await expect(figure(page, 'fps').locator('dd')).toHaveText(/^\d+ fps$/);
    await expect(figure(page, 'frame-gap').locator('dd')).toHaveText(/^\d+ ms$/);
    await expect(figure(page, 'input').locator('dd')).toHaveText(/^(\d+ ms|no input yet)$/);
    // No file yet.
    await expect(figure(page, 'parse-time').locator('dd')).toHaveText('—');
    await expect(figure(page, 'parsed').locator('dd')).toHaveText('—');
    await expect(figure(page, 'parsed-again').locator('dd')).toHaveText('—');

    await recordStrip(page);
    // 20,000 lines, about 600 KiB: under 1 MiB, so "Parsed" is in KiB.
    const size = await pick(page, made(20_000));
    expect(size).toBeLessThan(1024 * 1024);
    const kib = Math.ceil(size / 1024);
    await expect(figure(page, 'parsed').locator('dd')).toHaveText(`${kib} of ${kib} KiB`, {
      timeout: 30_000,
    });
    await expect(figure(page, 'parsed')).toHaveAttribute('data-value', String(size));
    await expect(figure(page, 'parsed')).toHaveAttribute('data-size', String(size));
    await expect(figure(page, 'parse-time').locator('dd')).toHaveText(/^\d+\.\d s$/);
    await expect(figure(page, 'parse-time')).toHaveAttribute('data-value', /^\d+(\.\d+)?$/);
    // Nothing restarted, so nothing was parsed again.
    await expect(figure(page, 'parsed-again').locator('dd')).toHaveText('—');
    await expect(figure(page, 'parsed-again')).toHaveAttribute('data-value', '0');
    // "Parse time" fills in the same render as "Parsed", never after it.
    const log = await stripLog(page);
    expect(log.some(([, parsed]) => parsed !== '—')).toBe(true);
    expect(log.filter(([time, parsed]) => parsed !== '—' && time === '—')).toEqual([]);
    // The page's own figures carry their raw values too.
    await expect(figure(page, 'fps')).toHaveAttribute('data-value', /^\d+$/);
    await expect(figure(page, 'frame-gap')).toHaveAttribute('data-value', /^\d+(\.\d+)?$/);
    // An input gives the latency a value.
    await page.getByRole('heading', { name: 'Large-file editor' }).click();
    await expect(figure(page, 'input').locator('dd')).toHaveText(/^\d+ ms$/, { timeout: 5_000 });
    await expect(figure(page, 'input')).toHaveAttribute('data-value', /^\d+(\.\d+)?$/);
  });

  for (const other of ORDER.filter((b) => b !== build))
    test(`${name}: the ${BUILDS[other].name} link opens that build, with no parameters`, async ({
      page,
    }) => {
      // Started, as a user would find it: WebKit can drop a click made while the Isoloop page starts.
      await open(page, `${path}?editor=main&read=topic`);
      const builds = page.getByRole('status').locator('[data-build]');
      await expect(builds).toHaveText('Build: IsoloopNativeNative + worker');
      await expect(builds.locator('[aria-current="page"]')).toHaveText(name);
      await expect(builds.getByRole('link')).toHaveText(
        ORDER.filter((b) => b !== build).map((b) => BUILDS[b].name),
      );
      const target = new URL(BUILDS[other].path, new URL('/', page.url()));
      await Promise.all([
        page.waitForURL(target.href),
        builds.getByRole('link', { name: BUILDS[other].name, exact: true }).click(),
      ]);
      await expect(page).toHaveTitle(tab(other));
      const url = new URL(page.url());
      expect(url.pathname).toBe(new URL(BUILDS[other].path, 'http://x/').pathname);
      expect(url.search).toBe('');
      await expect(
        page.getByRole('status').locator('[data-build] [aria-current="page"]'),
      ).toHaveText(BUILDS[other].name);
    });
}

/**
 * Counts the `parse.stats` records on the bus from `earliest`, as the
 * editor's readers start, through the E2E hook. A7c3 removes the hook and
 * this bound with it; the count's unit tests stay.
 */
async function countPublished(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Kernel = {
      subscribe(topic: unknown, fn: () => void, opts: { from: 'earliest' }): () => void;
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: Kernel;
      topics: Record<string, unknown>;
    };
    const seen = { n: 0 };
    Reflect.set(globalThis, 'statsPublished', seen);
    kernel.subscribe(
      topics['parseStats'],
      () => {
        seen.n += 1;
      },
      { from: 'earliest' },
    );
  });
}

const published = (page: Page): Promise<number> =>
  page.evaluate(() => Number(Reflect.get(Reflect.get(globalThis, 'statsPublished') ?? {}, 'n')));

for (const read of ['watch', 'topic'] as const) {
  const hook = read === 'topic' ? 'useTopic' : 'useWatch';

  test(`Isoloop, read=${read}: the isolate editor reads with ${hook} and counts the values shown`, async ({
    page,
  }) => {
    await open(page, read === 'topic' ? './?read=topic' : './');
    await countPublished(page);
    const editor = page.locator('[data-surface="editor"] [data-part="editor"]');
    // The editor says how it reads, from its own config.
    await expect(editor).toHaveAttribute('data-read', read);
    await expect(strip(page).locator('[data-read]')).toHaveText(`Stats read with: ${hook}`);
    // Shown before any file too, 0 included.
    const shown = summary(page).locator('[data-stats-shown]');
    await expect(shown).toHaveText(/^Stats updates shown: \d+$/);
    // What the editor counted before the hook subscribed: the hook hears at
    // most one of those again, the value the topic retains.
    const before = Number(await shown.getAttribute('data-stats-shown'));

    await pick(page, made(20_000));
    await expect(summary(page)).toHaveAttribute('data-records', '20000', { timeout: 30_000 });
    // The text and the raw value agree, read together: another value can come meanwhile.
    await expect
      .poll(() =>
        shown.evaluate(
          (el) =>
            el.textContent ===
            `Stats updates shown: ${Number(el.getAttribute('data-stats-shown')).toLocaleString('en')}`,
        ),
      )
      .toBe(true);
    const count = Number(await shown.getAttribute('data-stats-shown'));
    expect(count).toBeGreaterThan(0);
    // Published is read after the count, so it's never short of what the count saw.
    expect(count).toBeLessThanOrEqual(before + (await published(page)));
  });
}

test('Isoloop, editor=main: no reader line and no count', async ({ page }) => {
  await open(page, './?editor=main&read=topic');
  await expect(summary(page)).toBeVisible();
  await expect(strip(page).locator('[data-read]')).toHaveCount(0);
  await expect(summary(page).locator('[data-stats-shown]')).toHaveCount(0);
});

/** `lines` records of about 125 bytes each: about 37 MB for 300,000. */
const padded = (lines: number): string =>
  `${JSON.stringify({ level: 'info', pad: 'x'.repeat(100) })}\n`.repeat(lines);

for (const build of ['isoloop', 'native-workers'] as const)
  test(`${BUILDS[build].name}: the parse time holds once the engine is down for good`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, BUILDS[build].path);
    await pick(page, padded(300_000));
    await expect(figure(page, 'parsed')).toHaveAttribute('data-value', /^[1-9]\d{5,}$/, {
      timeout: 60_000,
    });
    // Four crashes in a row: the engine stays down (decision 97).
    const crash = page.getByRole('group', { name: 'Engine' }).locator('button[name="crash"]');
    for (let i = 0; i < 4; i += 1)
      // oxlint-disable-next-line no-await-in-loop -- each crash waits for the restart before it
      await crash.click({ timeout: 30_000 });
    await expect(page.getByRole('status').locator('[data-failure="engine"]')).toContainText(
      'The engine stopped',
      { timeout: 30_000 },
    );
    // The parse never reached the end, so only the stop can hold the clock.
    const parsed = Number(await figure(page, 'parsed').getAttribute('data-value'));
    expect(parsed).toBeLessThan(Number(await figure(page, 'parsed').getAttribute('data-size')));
    await page.waitForTimeout(1_000);
    const time = figure(page, 'parse-time');
    const shown = await time.locator('dd').innerText();
    const value = await time.getAttribute('data-value');
    await page.waitForTimeout(3_000);
    await expect(time.locator('dd')).toHaveText(shown);
    await expect(time).toHaveAttribute('data-value', value ?? '');

    // Another file: the engine stays down, so it gets no progress, and the
    // last file's figures go (the maintainer's ruling on A7c2's review).
    await pick(page, made(5_000));
    await expect(page.getByRole('region', { name: 'Files' })).toContainText('strip.ndjson');
    // The status bar has no record for this file either: it shows why the
    // engine stopped, and no share of the new file (the old file's bytes
    // over the new file's size, before).
    const status = page.getByRole('status');
    await expect(status.locator('[data-engine]')).toHaveCount(0);
    await expect(status.locator('[data-failure="engine"]')).toContainText('The engine stopped');
    for (const key of ['parse-time', 'parsed', 'parsed-again'] as const) {
      // oxlint-disable-next-line no-await-in-loop -- one figure after another
      await expect(figure(page, key).locator('dd')).toHaveText('—');
      // oxlint-disable-next-line no-await-in-loop -- one figure after another
      await expect(figure(page, key)).not.toHaveAttribute('data-value');
    }
  });

/** Starts a log of the strip's parse figures, each time the strip changes. */
async function recordStrip(page: Page): Promise<void> {
  await page.evaluate(() => {
    const log: string[][] = [];
    Reflect.set(globalThis, 'stripLog', log);
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page
    const text = (key: string): string =>
      document.querySelector(`.metrics-strip [data-metric="${key}"] dd`)?.textContent ?? '';
    const el = document.querySelector('.metrics-strip');
    if (!el) throw new Error('no strip');
    new MutationObserver(() => log.push([text('parse-time'), text('parsed')])).observe(el, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

const stripLog = (page: Page): Promise<string[][]> =>
  page.evaluate(() => {
    const log: unknown = Reflect.get(globalThis, 'stripLog');
    return Array.isArray(log)
      ? log.map((row: unknown) => (Array.isArray(row) ? row.map(String) : []))
      : [];
  });

for (const build of ['isoloop', 'native-workers'] as const)
  test(`${BUILDS[build].name}: the parse figures stay through an engine restart`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await open(page, BUILDS[build].path);
    await pick(page, padded(300_000));
    await expect(figure(page, 'parsed')).toHaveAttribute('data-value', /^[1-9]\d{5,}$/, {
      timeout: 60_000,
    });
    await recordStrip(page);
    await page.getByRole('group', { name: 'Engine' }).locator('button[name="crash"]').click();
    await expect(page.getByRole('status').locator('[data-restarts]')).toHaveText(
      'Engine restarts: 1',
      { timeout: 30_000 },
    );
    // The restarted engine parses on to the end.
    await expect
      .poll(
        async () =>
          (await figure(page, 'parsed').getAttribute('data-value')) ===
          (await figure(page, 'parsed').getAttribute('data-size')),
        { timeout: 90_000 },
      )
      .toBe(true);
    const log = await stripLog(page);
    expect(log.length).toBeGreaterThan(0);
    // The restarted engine's first record names no file: neither figure blanks for it.
    expect(log.filter(([time, parsed]) => time === '—' || parsed === '—')).toEqual([]);
    // And the parse time never goes back.
    const times = log.map(([time]) => Number.parseFloat(time ?? ''));
    expect(times.filter((t, i) => i > 0 && t < (times[i - 1] ?? 0))).toEqual([]);
  });

test('Isoloop: the count starts again for another file', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, './');
  const shown = summary(page).locator('[data-stats-shown]');
  const count = async (): Promise<number> => Number(await shown.getAttribute('data-stats-shown'));
  await pick(page, padded(300_000));
  await expect(summary(page)).toHaveAttribute('data-records', '300000', { timeout: 150_000 });
  const first = await count();
  // A parse of seconds hands the editor many values.
  expect(first).toBeGreaterThan(2);
  await pick(page, made(10));
  await expect(summary(page)).toHaveAttribute('data-records', '10', { timeout: 30_000 });
  // Without the reset the count would only grow; with it, it's this file's few values.
  await expect.poll(count, { timeout: 10_000 }).toBeLessThan(first);
});
