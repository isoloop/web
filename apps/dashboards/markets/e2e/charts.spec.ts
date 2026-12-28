import { expect, test, type Locator, type Page } from '@playwright/test';

const CHARTS = ['price', 'spread', 'volume'] as const;
const chart = (page: Page, name: string): Locator => page.locator(`[data-slot="${name}"] canvas`);

/** The chart's picture, copied from its canvas: on Firefox a screenshot can take over 10 s. */
const picture = async (el: Locator): Promise<string> =>
  el.evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('not a canvas');
    const copy = document.createElement('canvas');
    copy.width = canvas.clientWidth;
    copy.height = canvas.clientHeight;
    copy.getContext('2d')?.drawImage(canvas, 0, 0, copy.width, copy.height);
    return copy.toDataURL();
  });

/** Waits until the chart's picture differs from `before`. */
async function changes(el: Locator, before: string): Promise<void> {
  await expect.poll(async () => picture(el), { timeout: 10_000 }).not.toBe(before);
}

for (const build of ['isoloop', 'native'] as const) {
  test.describe(build, () => {
    test('changing the symbol filter redraws all three charts', async ({ page }) => {
      await page.goto(`/${build}/?size=lite&speed=10`);
      await Promise.all(CHARTS.map((c) => expect(chart(page, c)).toBeVisible()));
      // Let the charts fill, then freeze the picture to compare against.
      await page.waitForTimeout(3_000);
      const before = await Promise.all(CHARTS.map((c) => picture(chart(page, c))));
      await page.locator('select[name="symbol"]').selectOption('ETH-USD');
      await Promise.all(CHARTS.map((c, i) => changes(chart(page, c), before[i] ?? '')));
    });
  });
}

test('stopping one chart isolate leaves the others drawing', async ({ page }) => {
  await page.goto('/isoloop/?size=lite&speed=10');
  await page.waitForTimeout(2_000);
  await page.evaluate(() => window.kernel.stop('price'));
  await Promise.all(
    ['spread', 'volume'].map(async (c) => {
      const before = await picture(chart(page, c));
      await changes(chart(page, c), before);
    }),
  );
});

/**
 * Where a line chart's title and its series label sit in the canvas's top row,
 * in px from its left edge, read from the pixels: an isolate draws in a worker,
 * where the test can't see the calls. The title is grey and the label has the
 * series' colour. No screenshot here: on Firefox one can take over 10 s.
 */
async function topRow(page: Page, slot: string) {
  return chart(page, slot).evaluate((el) => {
    if (!(el instanceof HTMLCanvasElement)) throw new Error('not a canvas');
    const width = el.clientWidth;
    const ctx = new OffscreenCanvas(width, el.clientHeight).getContext('2d');
    if (!ctx) throw new Error('no 2D context');
    // On black, as faint edge pixels of the label would read as grey on their own.
    ctx.fillRect(0, 0, width, el.clientHeight);
    ctx.drawImage(el, 0, 0, width, el.clientHeight);
    // Rows 3 to 14: the text's, above the axis labels and the plot.
    const { data: px } = ctx.getImageData(0, 3, width, 12);
    const title = { left: width, right: -1 };
    const label = { left: width, right: -1 };
    for (let i = 0; i < px.length; i += 4) {
      const rgb = [px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0];
      const [lo, hi] = [Math.min(...rgb), Math.max(...rgb)];
      const box = hi - lo > 60 ? label : lo > 100 ? title : null;
      if (!box) continue;
      const x = (i / 4) % width;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
    }
    return { width, title, label };
  });
}

// The label used to start at a fixed 128px, inside any longer title.
for (const build of ['isoloop', 'native'] as const) {
  for (const width of [390, 820, 1280, 1920]) {
    test(`${build} at ${width}px: a chart's series label stays clear of its title`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${build}/?size=normal&speed=1`);
      await Promise.all(
        ['spread', 'vwap'].map(async (slot) => {
          await expect(chart(page, slot)).toHaveAttribute('data-drawn', /./, { timeout: 30_000 });
          await expect(async () => {
            const row = await topRow(page, slot);
            const at = `${slot}: ${JSON.stringify(row)}`;
            // Both are drawn, so the check below compares two real boxes.
            expect(row.title.right - row.title.left, at).toBeGreaterThan(80);
            expect(row.label.right - row.label.left, at).toBeGreaterThan(40);
            expect(row.label.left, at).toBeGreaterThan(row.title.right);
            expect(row.label.right, at).toBeLessThan(row.width - 2);
          }).toPass({ timeout: 10_000 });
        }),
      );
    });
  }
}
