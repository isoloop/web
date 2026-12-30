import { expect, test, type Locator } from '@playwright/test';

/**
 * Where a chart's texts and its plot sit in the canvas, in px from its left
 * edge, read from the pixels: an isolate draws in a worker, where the test
 * can't see the calls. The title and the axis values are grey; the series
 * labels, the lines and the bars have the series' colours.
 */
async function boxes(canvas: Locator) {
  return canvas.evaluate((el) => {
    if (!(el instanceof HTMLCanvasElement)) throw new Error('not a canvas');
    const { clientWidth: width, clientHeight: height } = el;
    const ctx = new OffscreenCanvas(width, height).getContext('2d');
    if (!ctx) throw new Error('no 2D context');
    // On black, as faint edge pixels of the label would read as grey on their own.
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(el, 0, 0, width, height);
    // The box of the grey or the coloured pixels from (left, top) to (width, bottom).
    const read = (kind: 'grey' | 'colour', left: number, top: number, bottom: number) => {
      const box = { left: width, right: -1 };
      const { data: px } = ctx.getImageData(0, top, width, bottom - top);
      for (let i = 0; i < px.length; i += 4) {
        const x = (i / 4) % width;
        if (x < left) continue;
        const rgb = [px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0];
        const [lo, hi] = [Math.min(...rgb), Math.max(...rgb)];
        // The dashed baseline is a darker grey than 100.
        if (kind === 'colour' ? hi - lo <= 60 : hi - lo > 60 || lo <= 100) continue;
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x);
      }
      return box;
    };
    // Rows 3 to 14 hold the header's text, and 18 and down the plot and the axis values.
    const plot = read('colour', 0, 18, height);
    return {
      width,
      title: read('grey', 0, 3, 15),
      labels: read('colour', 0, 3, 15),
      plot,
      // Right of the plot only: two lines that cross can blend to grey.
      axis: read('grey', plot.right + 1, 18, height),
    };
  });
}

// The labels used to start at a fixed 128px, inside any longer title, and the
// price chart's ran past the right edge, as did a long axis value. One page
// for all widths: each page starts a worker per widget, and more of them side
// by side slow the other tests down.
for (const build of ['isoloop', 'native'] as const) {
  test(`${build}: a chart's labels and axis values stay whole and apart at every width`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto(`/${build}/?size=normal&speed=1`);
    for (const width of [390, 820, 1280, 1920]) {
      /* oxlint-disable no-await-in-loop -- one width after the other, on one page */
      await page.setViewportSize({ width, height: 900 });
      for (const slot of ['price', 'spread', 'volume', 'vwap']) {
        const canvas = page.locator(`[data-slot="${slot}"] canvas`);
        await expect(canvas).toHaveAttribute('data-drawn', /./, { timeout: 30_000 });
        await expect(async () => {
          const b = await boxes(canvas);
          const at = `${slot} at ${width}px: ${JSON.stringify(b)}`;
          // Everything is drawn, so the checks below compare real boxes.
          expect(b.title.right - b.title.left, at).toBeGreaterThan(60);
          expect(b.axis.right - b.axis.left, at).toBeGreaterThan(15);
          expect(b.plot.right, at).toBeGreaterThan(0);
          // The axis values are whole, and the plot stays out of the 64px or
          // more they have, where a bar would hide the start of a value.
          expect(b.plot.right, at).toBeLessThanOrEqual(b.width - 64);
          expect(b.axis.right, at).toBeLessThan(b.width - 2);
          expect(b.axis.left - b.plot.right, at).toBeGreaterThan(2);
          // Bars have no label.
          if (slot === 'volume') return;
          expect(b.labels.right - b.labels.left, at).toBeGreaterThan(40);
          expect(b.labels.left, at).toBeGreaterThan(b.title.right);
          expect(b.labels.right, at).toBeLessThan(b.width - 4);
          // Firefox sometimes stalls for about 10 s while a page's canvas is
          // read, so the wait is well past one stall.
        }).toPass({ timeout: 40_000 });
        if (slot === 'volume') continue;
        // One good reading isn't enough: a label can be cut only while its
        // value is long. A canvas that is between two draws has no label.
        for (let i = 0; i < 5; i++) {
          await page.waitForTimeout(200);
          const b = await boxes(canvas);
          const at = `${slot} at ${width}px, reading ${i + 1}: ${JSON.stringify(b)}`;
          expect(b.labels.right, at).toBeLessThan(b.width - 2);
        }
      }
      /* oxlint-enable no-await-in-loop */
    }
  });
}
