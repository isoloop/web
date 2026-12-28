// The output viewer (M9 A5b): the current plan's output in the virtualised
// list the input uses, its scroll range half lines, half bytes (decision 88).
// End shows the last output line once the output is whole, under 200,000
// lines (the range is the lines' own height) and over (its second half
// follows the input bytes). A new query starts the output at its top, in a
// new scrolling element (decisions 87 and 88). Past the memory cap the
// viewer says why there are no lines (decision 79), and side by side its
// rows still start level with the input's. The editor runs in an
// isolate and on the main thread; the engine in an isolate (engine.spec.ts
// pages the output of an engine on the main thread). The specs drop their
// files on the page and type their queries into the query box; with no
// query, the output is every record as it is.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  killEditor,
  openMade,
  output,
  outputDone,
  outputPort,
  outputSettled,
  rowShowsWhole,
  typeQuery,
} from './output-file.ts';

const ready = async (page: Page, editor: string): Promise<void> => {
  await page.goto(`./?editor=${editor}&engine=isolate`);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
};

for (const editor of ['isolate', 'main'] as const) {
  for (const lines of [150_000, 400_000]) {
    test(`editor=${editor}: End shows the last output line of ${lines.toLocaleString('en')} once the output is whole`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await ready(page, editor);
      await openMade(page, 'short', lines);
      await outputDone(page, lines);
      // Under 200,000 lines the range is the lines' own height; over, the full range.
      const height = Number(await output(page).getAttribute('data-height'));
      if (lines <= 200_000) expect(height).toBe((lines + 1) * 20);
      else expect(height).toBe(8_000_000);

      await outputPort(page).focus();
      await page.keyboard.press('End');
      await outputSettled(page);
      const last = output(page).locator(`.viewer-row[data-line="${lines}"]`);
      await expect(last.locator('.viewer-text')).toHaveText(`{"n":${lines}}`, {
        timeout: 15_000,
      });
      expect(await rowShowsWhole(page, lines)).toBe(true);
      // And Home goes back to the first.
      await page.keyboard.press('Home');
      await outputSettled(page);
      await expect(output(page)).toHaveAttribute('data-top-line', '1');
      await expect(output(page).locator('.viewer-row[data-line="1"] .viewer-text')).toHaveText(
        '{"n":1}',
      );
    });
  }

  test(`editor=${editor}: a new query starts the output at its top, in a new viewport`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await ready(page, editor);
    await openMade(page, 'short', 20_000);
    await outputDone(page, 20_000);
    await outputPort(page).evaluate((el) => {
      el.scrollTop = 100_000;
    });
    await expect(output(page)).toHaveAttribute('data-scroll-top', '100000');
    await expect(output(page)).toHaveAttribute('data-top-line', '5001');
    const before = await outputPort(page).elementHandle();

    const second = await typeQuery(page, '| fields n');
    await expect(output(page)).toHaveAttribute('data-plan', second, { timeout: 30_000 });
    await expect(output(page)).toHaveAttribute('data-scroll-top', '0');
    await expect(output(page)).toHaveAttribute('data-top-line', '1');
    expect(await before?.evaluate((el) => el.isConnected)).toBe(false);
    expect(await outputPort(page).evaluate((el) => el.scrollTop)).toBe(0);
    await outputDone(page, 20_000);
    await expect(output(page).locator('.viewer-row[data-line="1"] .viewer-text')).toHaveText(
      '{"n":1}',
    );
  });

  test(`editor=${editor}: says why there are no lines once the output is past the memory cap, its rows level with the input's`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // Over 1100 px, where the viewers sit side by side.
    await page.setViewportSize({ width: 1280, height: 900 });
    await ready(page, editor);
    // A group per line, each over 200 bytes: past 60 MiB of groups well before the end.
    await typeQuery(page, '| count by msg');
    await openMade(page, 'long', 350_000);
    const notice = output(page).locator('[data-notice="over_memory_cap"]');
    await expect(notice).toBeVisible({ timeout: 120_000 });
    await expect(notice).toContainText('60 MiB');
    await expect(output(page)).toHaveAttribute('data-unavailable', 'over_memory_cap');
    // The notice sits in its own row, shared with the input viewer: both
    // viewers' ports still start level.
    const top = async (viewer: 'input' | 'output'): Promise<number | undefined> =>
      (await page.locator(`[data-viewer="${viewer}"] .viewer-port`).boundingBox())?.y;
    const inputTop = await top('input');
    expect(inputTop).toBeDefined();
    expect(await top('output')).toBe(inputTop);
    await expect(output(page).locator('.viewer-row[data-line]')).toHaveCount(0);
    // The summary still counts every line.
    await expect(page.locator('[data-panel="summary"]')).toHaveAttribute('data-records', '350000', {
      timeout: 120_000,
    });
  });
}

test('editor=isolate: says why there are no lines again after the editor restarts over the cap', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ready(page, 'isolate');
  await typeQuery(page, '| count by msg');
  await openMade(page, 'long', 350_000);
  const notice = output(page).locator('[data-notice="over_memory_cap"]');
  await expect(notice).toBeVisible({ timeout: 120_000 });
  await expect(output(page).locator('.viewer-head [data-lines]')).toHaveText('Lines not shown');
  await expect(output(page)).toHaveAttribute('data-done', '', { timeout: 120_000 });
  await killEditor(page);
  await expect(output(page).locator('[data-notice="over_memory_cap"]')).toBeVisible({
    timeout: 30_000,
  });
  await expect(output(page).locator('.viewer-head [data-lines]')).toHaveText('Lines not shown');
});
