// The input viewer (M9 A5a): a 200 MB file scrolled while the engine parses
// it. Each scroll fills the rows in view with the file's own lines, asked for
// in pages by `request` on `results.page`, and every reply stays under the
// 256 KiB a record may be (decision 11), as the bus counts it. The viewer
// asks only for what's near the view, never the whole file. The editor runs
// in an isolate and on the main thread; the engine in an isolate (on the
// main thread it can't answer pages yet: the shell README's "Not yet"). The
// page has no file controls yet (A6), so the spec publishes the file through
// the kernel the E2E build exposes. Another file, as long or longer, and an
// empty one each show their own lines, never the last file's (decision 85).
// A view left alone keeps its line at the top while the parse takes the
// file past the height cap (400,000 lines), where offsets are scaled.
import { expect, test } from './fixtures.ts';
import {
  MAX_REPLY_BYTES,
  openBigFile,
  openTagged,
  scrollTo,
  total,
  viewer,
} from './viewer-file.ts';

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: scrolls a 200 MB file during its parse, in pages under 256 KiB`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const file = await openBigFile(page);

    // Scroll while the parse runs: to the top, through the lines parsed so
    // far, and back, each time to a line the engine has already read.
    await expect.poll(() => total(page), { timeout: 60_000 }).toBeGreaterThan(20_000);
    let duringParse = 0;
    for (const at of [0.05, 0.9, 0.5, 0.2, 0.75, 0.01]) {
      // oxlint-disable-next-line no-await-in-loop
      const lines = await total(page);
      if (lines < file.lines) duringParse += 1;
      // oxlint-disable-next-line no-await-in-loop
      await scrollTo(page, Math.max(1, Math.floor(lines * at)));
    }
    // At least the first scrolls ran while the parse did.
    expect(duringParse).toBeGreaterThan(0);

    // Once parsed, the last line is there too.
    await expect.poll(() => total(page), { timeout: 180_000 }).toBe(file.lines);
    await scrollTo(page, file.lines);

    const reads = await viewer(page).evaluate((el) => ({
      replies: Number(el.getAttribute('data-page-replies')),
      failed: Number(el.getAttribute('data-page-failed')),
      maxBytes: Number(el.getAttribute('data-page-max-bytes')),
      maxCount: Number(el.getAttribute('data-page-max-count')),
    }));
    expect(reads.replies).toBeGreaterThan(0);
    expect(reads.maxBytes).toBeGreaterThan(0);
    expect(reads.maxBytes).toBeLessThan(MAX_REPLY_BYTES);
    // Pages of a block at most, a few hundred of them, for a million lines.
    expect(reads.maxCount).toBeLessThanOrEqual(200);
    expect(reads.replies).toBeLessThan(1_000);
    expect(reads.failed).toBe(0);
    // Only the rows near the view are in the page.
    expect(await viewer(page).locator('.viewer-row').count()).toBeLessThan(100);
  });
}

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: another file, as long or longer, and an empty one show their own lines`, async ({
    page,
  }) => {
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const row = (line: number) =>
      viewer(page).locator(`.viewer-row[data-line="${line}"] .viewer-text`);

    const a = await openTagged(page, 'a', 5_000);
    await expect(viewer(page)).toHaveAttribute('data-file', a);
    await expect.poll(() => total(page)).toBe(5_000);
    await scrollTo(page, 100);
    await expect(row(100)).toContainText('{"n":100,"f":"a"');

    // As long, then longer: the counts never go down, so only the id says
    // the pages are another file's.
    for (const [tag, lines] of [
      ['b', 5_000],
      ['c', 7_000],
    ] as const) {
      // oxlint-disable-next-line no-await-in-loop
      const id = await openTagged(page, tag, lines);
      // oxlint-disable-next-line no-await-in-loop
      await expect(viewer(page)).toHaveAttribute('data-file', id);
      // oxlint-disable-next-line no-await-in-loop
      await expect.poll(() => total(page)).toBe(lines);
      // A new file may start shorter than the view was, which moves the
      // scroll offset, so the spec scrolls to the line again.
      // oxlint-disable-next-line no-await-in-loop
      await scrollTo(page, 100);
      // oxlint-disable-next-line no-await-in-loop
      await expect(row(100)).toContainText(`{"n":100,"f":"${tag}"`);
      // oxlint-disable-next-line no-await-in-loop
      await expect(viewer(page).locator('.viewer-text', { hasText: '"f":"a"' })).toHaveCount(0);
    }

    const empty = await openTagged(page, 'empty', 0);
    await expect(viewer(page)).toHaveAttribute('data-file', empty);
    await expect.poll(() => total(page)).toBe(0);
    await expect(viewer(page).locator('.viewer-row')).toHaveCount(0);
    await expect(viewer(page).locator('[data-lines]')).toHaveText('0 lines');
  });
}

/** The 1-based line whose row is at the top of the viewport, by where the page draws it. */
async function lineAtTop(page: import('@playwright/test').Page): Promise<number> {
  return viewer(page)
    .locator('.viewer-port')
    .evaluate((port) => {
      const top = port.getBoundingClientRect().top + port.clientTop;
      let best = { line: 0, gap: Infinity };
      for (const row of port.querySelectorAll('.viewer-row')) {
        const gap = Math.abs(row.getBoundingClientRect().top - top);
        if (gap < best.gap) best = { line: Number(row.getAttribute('data-line')), gap };
      }
      return best.gap < 2 ? best.line : -1;
    });
}

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: a view left alone keeps its line while the parse passes the height cap`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const file = await openBigFile(page);
    await expect.poll(() => total(page), { timeout: 60_000 }).toBeGreaterThan(50_100);
    await scrollTo(page, 50_000);
    const atScroll = await total(page);
    // The parse is still below the cap, so it crosses it while the view waits.
    expect(atScroll).toBeLessThan(400_000);
    expect(await lineAtTop(page)).toBe(50_000);

    await expect.poll(() => total(page), { timeout: 180_000 }).toBe(file.lines);
    // The page's own scroll to the held line's new offset has landed.
    await expect.poll(() => lineAtTop(page)).toBe(50_000);
    await expect(viewer(page).locator('.viewer-row[data-line="50000"] .viewer-text')).toContainText(
      '{"n":50000,',
    );
    // And a user scroll still goes where it's asked to.
    await scrollTo(page, 900_000);
    expect(await lineAtTop(page)).toBe(900_000);
  });
}
