// The summary panel and the error list (M9 A5b). The summary is a watch on
// `parse.stats`, so it fills while the engine parses; each map shows its
// `other` count once it's full (decision 72). The error list has one entry
// per line that isn't a record (decision 81). The editor runs in an isolate
// and on the main thread; the engine in an isolate.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { errorList, openMade, summary } from './output-file.ts';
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
