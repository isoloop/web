// The query box after the editor's isolate crashes and restarts
// (isoloop/web#539): it shows the query the output follows, which counts as
// published, so neither the restart nor typing the same query again starts
// the output over. On the main thread an editor comes back with a reload,
// which loses the query. What a bus crash does to the box, and typing before
// the query is back, are in bus-crash.spec.ts.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { killEditor, openMade, output, outputDone, typeQuery } from './output-file.ts';
import { reads, readsSoFar } from './reads.ts';
import { viewer } from './viewer-file.ts';

const LINES = 2_000;
/** Longer than the box waits before it publishes (`PUBLISH_AFTER_MS`, 400 ms). */
const PAST_THE_PAUSE_MS = 1_500;

const box = (page: Page) => page.locator('[data-query]');
const field = (page: Page) => page.getByRole('textbox', { name: 'Query' });
const lineOne = (page: Page) => output(page).locator('.viewer-row[data-line="1"] .viewer-text');
const inputLineOne = (page: Page) =>
  viewer(page).locator('.viewer-row[data-line="1"] .viewer-text');

async function openWith(page: Page): Promise<void> {
  await page.goto('./');
  await openMade(page, 'short', LINES);
  await outputDone(page, LINES);
}

test('a restarted editor shows the query the output follows, and the output doesn’t start again', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openWith(page);
  const plan = await typeQuery(page, 'n=7');
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await outputDone(page, 1);
  await reads(page, 'count');
  const shows = async (text: string) => {
    await expect(field(page)).toHaveValue(text);
    await expect(box(page)).toHaveAttribute('data-state', 'valid');
    await expect(box(page)).toHaveAttribute('data-plan', plan);
    await expect(output(page)).toHaveAttribute('data-plan', plan);
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText('{"n":7}');
    await expect(inputLineOne(page)).toHaveText('{"n":1}');
  };
  const same = async (text: string) => {
    await shows(text);
    // Nothing is published, however long the box waits: an output that starts
    // again gets a new plan, and reads the file again.
    const before = await readsSoFar(page);
    await page.waitForTimeout(PAST_THE_PAUSE_MS);
    await shows(text);
    expect(await readsSoFar(page)).toBe(before);
  };
  await killEditor(page);
  await same('n=7');
  // The same query with a space more is still the one published.
  await field(page).press('End');
  await field(page).press('Space');
  await same('n=7 ');
  // What was published last is what comes back, however often the editor restarts.
  await killEditor(page);
  await same('n=7');

  // Clearing the box shows every record again.
  await field(page).fill('');
  await expect(output(page)).not.toHaveAttribute('data-plan', plan);
  await outputDone(page, LINES);
});

test('text that was never published goes with the crash: the box shows the query before it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openWith(page);
  const plan = await typeQuery(page, 'n=7');
  await field(page).fill('n=7,8');
  await expect(box(page)).toHaveAttribute('data-state', 'invalid');
  await killEditor(page);
  await expect(field(page)).toHaveValue('n=7');
  await expect(box(page)).toHaveAttribute('data-state', 'valid');
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await outputDone(page, 1);
  // The next query runs as it would have before.
  const next = await typeQuery(page, 'n=8');
  await expect(output(page)).toHaveAttribute('data-plan', next);
  await expect(lineOne(page)).toHaveText('{"n":8}');
});

test('text typed into the crashed editor’s box, before the restarted one draws its own, is lost', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openWith(page);
  const plan = await typeQuery(page, 'n=7');
  await outputDone(page, 1);
  await expect(
    page.getByRole('group', { name: 'Editor' }).locator('button[name="crash"]'),
  ).toBeEnabled();
  // In one task with the crash, so always before the restart.
  const typed = await field(page).evaluate((el) => {
    if (!(el instanceof HTMLInputElement)) throw new Error('no query field');
    document
      .querySelector<HTMLButtonElement>('[role="group"][aria-label="Editor"] button[name="crash"]')
      ?.click();
    el.value = 'n=71';
    el.dataset['crashed'] = '';
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    return el.value;
  });
  expect(typed).toBe('n=71');
  // The restarted editor's own field, not the one typed into.
  await expect(field(page)).not.toHaveAttribute('data-crashed', { timeout: 30_000 });
  await expect(field(page)).toHaveValue('n=7');
  await page.waitForTimeout(PAST_THE_PAUSE_MS);
  await expect(field(page)).toHaveValue('n=7');
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await outputDone(page, 1);
});

test('a box cleared before the crash comes back empty, and stays the query published', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openWith(page);
  await typeQuery(page, 'n=7');
  const plan = await typeQuery(page, '');
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await outputDone(page, LINES);
  await killEditor(page);
  await expect(field(page)).toHaveValue('');
  await field(page).press('Space');
  await page.waitForTimeout(PAST_THE_PAUSE_MS);
  await expect(field(page)).toHaveValue(' ');
  await expect(box(page)).toHaveAttribute('data-plan', plan);
  await expect(output(page)).toHaveAttribute('data-plan', plan);
});
