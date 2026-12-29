import { expect, test, type Locator } from '@playwright/test';

/**
 * Where a line chart's title and its series label sit in the canvas's top row,
 * in px from its left edge, read from the pixels: an isolate draws in a worker,
 * where the test can't see the calls. The title is grey and the label has the
 * series' colour.
 */
async function topRow(canvas: Locator) {
  return canvas.evaluate((el) => {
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

// The label used to start at a fixed 128px, inside any longer title. One page
// for all widths: each page starts a worker per widget, and more of them side
// by side slow the other tests down.
for (const build of ['isoloop', 'native'] as const) {
  test(`${build}: a chart's series label stays clear of its title at every width`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(`/${build}/?size=normal&speed=1`);
    for (const width of [390, 820, 1280, 1920]) {
      /* oxlint-disable no-await-in-loop -- one width after the other, on one page */
      await page.setViewportSize({ width, height: 900 });
      for (const slot of ['spread', 'vwap']) {
        const canvas = page.locator(`[data-slot="${slot}"] canvas`);
        await expect(canvas).toHaveAttribute('data-drawn', /./, { timeout: 30_000 });
        await expect(async () => {
          const row = await topRow(canvas);
          const at = `${slot} at ${width}px: ${JSON.stringify(row)}`;
          // Both are drawn, so the check below compares two real boxes.
          expect(row.title.right - row.title.left, at).toBeGreaterThan(80);
          expect(row.label.right - row.label.left, at).toBeGreaterThan(40);
          expect(row.label.left, at).toBeGreaterThan(row.title.right);
          expect(row.label.right, at).toBeLessThan(row.width - 2);
          // Firefox sometimes stalls for about 10 s while a page's canvas is
          // read, so the wait is well past one stall.
        }).toPass({ timeout: 40_000 });
      }
      /* oxlint-enable no-await-in-loop */
    }
  });
}
