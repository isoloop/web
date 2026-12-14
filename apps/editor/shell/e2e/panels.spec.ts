// The summary panel and the error list (M9 A5b). The summary is a watch on
// `parse.stats`, so it fills while the engine parses; each map shows its
// `other` count once it's full (decision 72). The error list has one entry
// per line that isn't a record (decision 81), of the open file only: each
// error names its file, in every placement of the editor and the engine. An
// editor that restarts lists the errors again from the topic, and says so
// when the topic no longer holds the file's first ones. The editor runs in an
// isolate and on the main thread; the engine in an isolate, and on the main
// thread for the error list.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { errorList, killEditor, openMade, summary } from './output-file.ts';
import { openBigFile, total } from './viewer-file.ts';

const ready = async (page: Page, editor: string): Promise<void> => {
  await page.goto(`./?editor=${editor}&engine=isolate`);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
};

const records = async (page: Page): Promise<number> =>
  Number((await summary(page).getAttribute('data-records')) ?? 0);

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: the summary fills during a parse`, async ({ page }) => {
    test.setTimeout(240_000);
    await ready(page, editor);
    await expect(summary(page)).toContainText('No counts yet');
    const file = await openBigFile(page);
    // Counts while the parse runs, below the file's lines.
    await expect.poll(() => records(page), { timeout: 60_000 }).toBeGreaterThan(0);
    const during = await records(page);
    expect(during).toBeLessThan(file.lines);
    expect(await total(page)).toBeLessThan(file.lines);
    // And all of them once it's done.
    await expect.poll(() => records(page), { timeout: 180_000 }).toBe(file.lines);
    const levels = summary(page).locator('[data-map="byLevel"]');
    await expect(levels).toHaveAttribute('data-keys', '3');
    await expect(levels).toContainText('error');
    await expect(summary(page).locator('[data-other]')).toHaveCount(0);
  });

  test(`editor=${editor}: the summary shows the other counts once a map is full`, async ({
    page,
  }) => {
    await ready(page, editor);
    // 300 lines, each with a new level and a new key: 256 of each are kept.
    // Then 10 more lines with the 300th again: `other` counts uses, not keys.
    await openMade(page, 'wide', 310);
    await expect(summary(page)).toHaveAttribute('data-records', '310', { timeout: 30_000 });
    await expect(summary(page)).toHaveAttribute('data-other-levels', '54');
    // Keys: `n` and `level`, then the first 254 of the 300 `k<n>`.
    await expect(summary(page)).toHaveAttribute('data-other-fields', '56');
    await expect(summary(page)).toHaveAttribute('data-other-services', '0');
    await expect(summary(page).locator('[data-map="byLevel"] [data-other]')).toHaveText('Other 54');
    await expect(summary(page).locator('[data-map="fields"] [data-other]')).toHaveText('Other 56');
    await expect(summary(page).locator('[data-map="byService"] [data-other]')).toHaveCount(0);
    await expect(summary(page).locator('[data-map="byLevel"]')).toHaveAttribute('data-keys', '256');
  });

  test(`editor=${editor}: lists each line that isn't a record once`, async ({ page }) => {
    await ready(page, editor);
    await expect(errorList(page)).toContainText('No errors');
    await openMade(page, 'errors', 1_000);
    await expect(summary(page)).toHaveAttribute('data-errors', '2', { timeout: 30_000 });
    const entries = errorList(page).locator('li');
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toHaveText('Line 3: not valid JSON');
    await expect(entries.nth(1)).toHaveText('Line 5: valid JSON, but not an object');
    await expect(summary(page)).toHaveAttribute('data-records', '998');

    // Another file: its errors only.
    await openMade(page, 'short', 10);
    await expect(summary(page)).toHaveAttribute('data-records', '10', { timeout: 30_000 });
    await expect(errorList(page)).toContainText('No errors');
  });
}

const entries = (page: Page) => errorList(page).locator('li');
const inputFile = (page: Page) => page.locator('[data-viewer="input"]');
/** Lines the engine has parsed, from the status line: "ready, N lines parsed". */
const linesParsed = async (page: Page): Promise<number> =>
  Number(
    (await page.getByRole('status').locator('[data-engine]').textContent())?.match(
      /(\d+) lines/,
    )?.[1],
  );
/**
 * The list says it's missing errors only once it has stayed short for 2 s
 * (the editor's MISSED_AFTER_MS), so a check that it doesn't waits longer.
 */
const expectNoNote = async (page: Page): Promise<void> => {
  await page.waitForTimeout(2_500);
  await expect(errorList(page)).not.toHaveAttribute('data-missed');
  await expect(errorList(page)).not.toContainText('missing');
};

for (const editor of ['isolate', 'main'] as const) {
  for (const engine of ['isolate', 'main'] as const) {
    test(`editor=${editor}, engine=${engine}: lists the open file's errors only`, async ({
      page,
    }) => {
      await page.goto(`./?editor=${editor}&engine=${engine}`);
      await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
        'data-engine',
        'ready',
      );
      await openMade(page, 'errors', 1_000);
      await expect(entries(page)).toHaveCount(2, { timeout: 30_000 });
      await openMade(page, 'errors7', 1_000);
      await expect(entries(page)).toHaveCount(1, { timeout: 30_000 });
      await expect(entries(page).nth(0)).toHaveText('Line 7: not valid JSON');
      await expect(summary(page)).toHaveAttribute('data-errors', '1');
    });

    test(`editor=${editor}, engine=${engine}: lists the first 100 of 5,000 errors, with no note`, async ({
      page,
    }) => {
      await page.goto(`./?editor=${editor}&engine=${engine}`);
      await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
        'data-engine',
        'ready',
      );
      await openMade(page, 'bad', 5_000);
      await expect(summary(page)).toHaveAttribute('data-errors', '5000', { timeout: 30_000 });
      await expect(entries(page).first()).toHaveAttribute('data-error-line', '1');
      await expect(entries(page)).toHaveCount(100);
      await expect(errorList(page)).toContainText('The first 100 of 5,000 lines with errors.');
      await expectNoNote(page);
    });
  }
}

test('editor=isolate: lists the errors of the same file opened twice, each time', async ({
  page,
}) => {
  await ready(page, 'isolate');
  const first = await openMade(page, 'errors', 1_000);
  await expect(entries(page)).toHaveCount(2, { timeout: 30_000 });
  const second = await openMade(page, 'errors', 1_000);
  expect(second.id).not.toBe(first.id);
  await expect(inputFile(page)).toHaveAttribute('data-file', second.id, { timeout: 30_000 });
  await expect(entries(page)).toHaveCount(2, { timeout: 30_000 });
  await expect(entries(page).nth(0)).toHaveText('Line 3: not valid JSON');
  await expect(entries(page).nth(1)).toHaveText('Line 5: valid JSON, but not an object');
});

test('editor=isolate: lists the errors again after the editor restarts', async ({ page }) => {
  await ready(page, 'isolate');
  await openMade(page, 'errors', 1_000);
  await expect(summary(page)).toHaveAttribute('data-records', '998', { timeout: 30_000 });
  await expect(entries(page)).toHaveCount(2);
  await killEditor(page);
  await expect(summary(page)).toHaveAttribute('data-records', '998', { timeout: 30_000 });
  await expect(entries(page)).toHaveCount(2, { timeout: 30_000 });
  await expect(entries(page).nth(0)).toHaveText('Line 3: not valid JSON');
  await expect(errorList(page)).not.toHaveAttribute('data-missed');
  await expect(errorList(page)).not.toContainText('No errors');
});

test('editor=isolate: lists the open file’s first errors again after a restart mid-parse', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ready(page, 'isolate');
  // Every line an error: far more than the 1,000 the topic keeps, but the
  // engine publishes only the first 100, so the topic still holds them.
  const lines = 2_000_000;
  await openMade(page, 'bad', lines);
  await expect
    .poll(async () => Number(await summary(page).getAttribute('data-errors')), { timeout: 60_000 })
    .toBeGreaterThan(0);
  // The restart comes before the parse is done.
  expect(await linesParsed(page)).toBeLessThan(lines);
  await killEditor(page);
  await expect(entries(page)).toHaveCount(100, { timeout: 30_000 });
  await expect(entries(page).first()).toHaveAttribute('data-error-line', '1');
  await expect(entries(page).last()).toHaveAttribute('data-error-line', '100');
  await expect(summary(page)).toHaveAttribute('data-errors', String(lines), { timeout: 120_000 });
  await expect(errorList(page)).toContainText('The first 100 of 2,000,000 lines with errors.');
  await expectNoNote(page);
});

/**
 * Publishes `count` errors on `parse.errors` under a file id no progress
 * names, so the topic, which keeps the last 1,000, drops the open file's.
 */
const pushOtherErrors = (page: Page, count: number): Promise<void> =>
  page.evaluate(async (n) => {
    type Kernel = { publish(topic: unknown, value: unknown): Promise<void> };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: Kernel;
      topics: Record<string, unknown> & { newFileId: () => string };
    };
    const id = topics.newFileId();
    // A hundred at a time, well under the calls the bus lets wait.
    for (let from = 1; from <= n; from += 100) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- a batch at a time
      await Promise.all(
        Array.from({ length: Math.min(100, n - from + 1) }, (_, i) =>
          kernel.publish(topics['parseErrors'], { id, line: from + i, reason: 'invalid_json' }),
        ),
      );
    }
  }, count);

test('editor=isolate: says the list is missing errors when the topic no longer holds them', async ({
  page,
}) => {
  await ready(page, 'isolate');
  await openMade(page, 'bad', 50);
  await expect(summary(page)).toHaveAttribute('data-errors', '50', { timeout: 30_000 });
  await expect(entries(page)).toHaveCount(50);
  // Another file's errors push the open file's out of the topic, and the
  // restarted editor reads what's left from `earliest`: none of the 50.
  await pushOtherErrors(page, 1_100);
  await killEditor(page);
  await expect(summary(page)).toHaveAttribute('data-errors', '50', { timeout: 30_000 });
  // While the list waits to say so, it never says "No errors".
  const deadline = Date.now() + 1_500;
  while (Date.now() < deadline) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- samples the list during the wait
    expect(await errorList(page).textContent()).not.toContain('No errors');
  }
  await expect(errorList(page)).toHaveAttribute('data-missed', '', { timeout: 10_000 });
  await expect(errorList(page).locator('.panel-note')).toHaveText(
    'This list is missing some of the file’s first 100 lines with errors.',
  );
  await expect(entries(page)).toHaveCount(0);
  await expect(errorList(page)).not.toContainText('No errors');
});
