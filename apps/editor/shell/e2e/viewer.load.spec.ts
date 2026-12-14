// The input viewer under load (M9 A5a): while the engine parses a 200 MB
// file, how long a scroll takes to show the file's own lines, from setting
// the scroll offset to the row's text in the page. Its median is asserted
// against a budget, as a regression check; the figures to quote come from
// the bench run (A9), not from here. Runs in the `-load` projects, one test
// at a time.
import { expect, test } from './fixtures.ts';
import { openBigFile, port, total, viewer } from './viewer-file.ts';

/** The median's budget, scaled by PERF_BUDGET_SCALE on CI runners. */
const SCROLL_BUDGET_MS = 250;
const SCALE = Number(process.env['PERF_BUDGET_SCALE'] ?? '1');
const SCROLLS = 15;

const median = (xs: number[]): number =>
  xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: a scroll during a 200 MB parse shows its lines within the budget`, async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const file = await openBigFile(page);
    await expect.poll(() => total(page), { timeout: 60_000 }).toBeGreaterThan(20_000);

    const times: number[] = [];
    // Seeded positions across the lines parsed so far, timed only while
    // the parse still runs.
    let seed = 7;
    const next = (): number => {
      seed = (seed * 16_807) % 2_147_483_647;
      return seed / 2_147_483_647;
    };
    for (let i = 0; i < SCROLLS; i += 1) {
      // oxlint-disable-next-line no-await-in-loop
      const lines = await total(page);
      if (lines >= file.lines) break;
      // oxlint-disable-next-line no-await-in-loop
      const parsedPx = Number(await viewer(page).getAttribute('data-parsed-px'));
      const t0 = Date.now();
      // oxlint-disable-next-line no-await-in-loop
      await port(page).evaluate(
        (el, top) => {
          el.scrollTop = top;
        },
        Math.floor(parsedPx * 0.95 * next()),
      );
      // The row at the top shows its line's own text.
      // oxlint-disable-next-line no-await-in-loop
      await expect
        .poll(
          () =>
            viewer(page).evaluate((el) => {
              const line = el.getAttribute('data-top-line');
              const text = el.querySelector(`.viewer-row[data-line="${line}"] .viewer-text`);
              return text?.textContent?.startsWith(`{"n":${line},`) === true;
            }),
          { intervals: [5], timeout: 15_000 },
        )
        .toBe(true);
      times.push(Date.now() - t0);
    }
    const mid = median(times);
    info.annotations.push({
      type: 'scroll to lines (ms)',
      description: `median ${mid}, all ${times.join(', ')}`,
    });
    expect(times.length).toBeGreaterThanOrEqual(3);
    expect(mid).toBeLessThan(SCROLL_BUDGET_MS * SCALE);
  });
}
