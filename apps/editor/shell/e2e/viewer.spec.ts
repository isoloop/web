// The input viewer (M9 A5a): a 200 MB file scrolled while the engine parses
// it. Each scroll fills the rows in view with the file's own lines, asked for
// in pages by `request` on `results.page`, and every reply stays under the
// 256 KiB a record may be (decision 11), as the bus counts it. The viewer
// asks only for what's near the view, never the whole file. The editor runs
// in an isolate and on the main thread; the engine in an isolate here
// (engine.spec.ts and strict-mode.spec.ts page it on the main thread). The
// spec makes each file in the page and drops it on the page (decision 99).
// Another file, as long or longer, and an
// empty one each show their own lines, never the last file's (decision 85).
// The scroll range follows bytes and is set once per file (decision 86): in
// a file past the height cap (400,000 lines), a view left alone keeps its
// line while the parse runs on, Home, End and the wheel go where they should
// during the parse, and the viewer never scrolls the page itself. Those specs
// start early in the parse and take one offset, not a search, so the parse's
// speed leaves them room. A file of a few huge lines then many short ones,
// and the reverse, reach their last line with End, in every engine. A new
// file starts at its top (decision 87).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  MAX_REPLY_BYTES,
  lineAtTop,
  openBigFile,
  openEven,
  openHugeFirst,
  openTagged,
  port,
  openHugeLast,
  scrollTo,
  setTop,
  settled,
  shownBelowTop,
  total,
  viewer,
} from './viewer-file.ts';

/** Counts `scrollIntoView` calls on the page, the host's way to scroll for an isolate. */
const countScrollIntoView = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    // oxlint-disable-next-line typescript/unbound-method -- applied to its element below
    const own = Element.prototype.scrollIntoView;
    Reflect.set(globalThis, 'scrollIntoViewCalls', 0);
    Element.prototype.scrollIntoView = function (this: Element, ...args) {
      Reflect.set(
        globalThis,
        'scrollIntoViewCalls',
        Number(Reflect.get(globalThis, 'scrollIntoViewCalls')) + 1,
      );
      return own.apply(this, args);
    };
  });
};
const scrollIntoViewCalls = (page: Page): Promise<number> =>
  page.evaluate(() => Number(Reflect.get(globalThis, 'scrollIntoViewCalls')));
const topLineAttr = async (page: Page): Promise<number> =>
  Number(await viewer(page).getAttribute('data-top-line'));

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
    // The last screen starts 28 lines above the last, clear of a horizontal scrollbar.
    await scrollTo(page, file.lines - 28);
    await expect(
      viewer(page).locator(`.viewer-row[data-line="${file.lines}"] .viewer-text`),
    ).toContainText(`{"n":${file.lines},`);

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

    // A file left at its top, then one as long: the view is the same, so
    // only the new id asks for the new file's pages.
    const s = await openTagged(page, 's', 5_000);
    await expect(viewer(page)).toHaveAttribute('data-file', s);
    await expect(row(1)).toContainText('{"n":1,"f":"s"');
    const a = await openTagged(page, 'a', 5_000);
    await expect(viewer(page)).toHaveAttribute('data-file', a);
    await expect.poll(() => total(page)).toBe(5_000);
    await expect(row(1)).toContainText('{"n":1,"f":"a"');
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
      // A new viewport, at the new file's top (decision 87).
      // oxlint-disable-next-line no-await-in-loop
      await expect(viewer(page)).toHaveAttribute('data-top-line', '1');
      // oxlint-disable-next-line no-await-in-loop
      expect(await port(page).evaluate((el) => el.scrollTop)).toBe(0);
      // oxlint-disable-next-line no-await-in-loop
      await expect(row(1)).toContainText(`{"n":1,"f":"${tag}"`);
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

test('a row that ends within half a pixel under the top edge is still the top line', async ({
  page,
}) => {
  await page.goto('./?editor=isolate&engine=isolate');
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  // Lines of one length, so what an offset shows doesn't depend on how the
  // parse reported them: offset 749 is line 38 with 0.3 px of its row left.
  await openEven(page, 100);
  await expect.poll(() => total(page)).toBe(100);
  await expect(viewer(page)).toHaveAttribute('data-height', '2000');
  await setTop(page, 749);
  await expect(viewer(page)).toHaveAttribute('data-top-line', '38');
  const shown = await shownBelowTop(page, 38);
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(0.5);
  expect(await lineAtTop(page)).toBe(38);
});

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: a view left alone keeps its line while the parse runs on to the end`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await countScrollIntoView(page);
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const file = await openBigFile(page);
    await expect.poll(() => total(page), { timeout: 60_000 }).toBeGreaterThan(50_100);
    // The range is at the height cap from the first record on.
    expect(Number(await viewer(page).getAttribute('data-height'))).toBe(8_000_000);
    // One offset, halfway down the part parsed so far, whatever the parse's
    // speed: a search for a given line could let the parse reach the end first.
    const parsedPx = Number(await viewer(page).getAttribute('data-parsed-px'));
    let offset = await setTop(page, Math.floor(parsedPx / 2));
    // An engine rounds where it draws a row, so a line with a small fraction
    // of a pixel left at the top edge can be drawn as gone, and the line at
    // the edge would then not be `data-top-line`. A scroll pixel here is
    // almost 3 px of rows, so one more leaves such a boundary behind.
    if ((await shownBelowTop(page, await topLineAttr(page))) < 1) {
      offset = await setTop(page, offset + 1);
    }
    const line = await topLineAttr(page);
    await expect(
      viewer(page).locator(`.viewer-row[data-line="${line}"] .viewer-text`),
    ).toContainText(`{"n":${line},`, { timeout: 15_000 });
    expect(await lineAtTop(page)).toBe(line);
    // The parse has most of the file still to go while the view waits.
    expect(await total(page)).toBeLessThan(file.lines / 2);

    await expect.poll(() => total(page), { timeout: 180_000 }).toBe(file.lines);
    // Nothing moved: not the offset, not the line, and nothing scrolled the page.
    expect(await port(page).evaluate((el) => el.scrollTop)).toBe(offset);
    expect(await lineAtTop(page)).toBe(line);
    await expect(
      viewer(page).locator(`.viewer-row[data-line="${line}"] .viewer-text`),
    ).toContainText(`{"n":${line},`);
    expect(await scrollIntoViewCalls(page)).toBe(0);
    // And a user scroll still goes where it's asked to.
    await scrollTo(page, 900_000);
    expect(await lineAtTop(page)).toBe(900_000);
  });

  test(`editor=${editor}: Home, End and the wheel go where they should while the file grows past the cap`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await countScrollIntoView(page);
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const file = await openBigFile(page);
    // The file is past the cap (over a million lines); the keys and the wheel
    // start early in its parse, so the parse's speed leaves them room.
    await expect.poll(() => total(page), { timeout: 60_000 }).toBeGreaterThan(50_100);
    // The range is at the height cap from the first record on.
    expect(Number(await viewer(page).getAttribute('data-height'))).toBe(8_000_000);
    await port(page).evaluate((el) => el.focus({ preventScroll: true }));

    // End: the range's end, past the lines parsed so far, which show as empty rows.
    const atEnd = await total(page);
    expect(atEnd).toBeLessThan(file.lines);
    await page.keyboard.press('End');
    // A smooth scroll may take a moment to land.
    await settled(page);
    expect(
      await port(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop),
    ).toBeLessThan(1);
    expect(await topLineAttr(page)).toBeGreaterThan(atEnd - 30);
    await expect(viewer(page).locator('.viewer-row[data-unparsed]').first()).toBeAttached();
    // Home: the first line.
    await page.keyboard.press('Home');
    expect(await settled(page)).toBe(0);
    expect(await topLineAttr(page)).toBe(1);

    // The wheel: each notch moves the view a bounded number of lines, never
    // back, from halfway down the part parsed so far.
    const parsedPx = Number(await viewer(page).getAttribute('data-parsed-px'));
    await setTop(page, Math.floor(parsedPx / 2));
    const box = await port(page).boundingBox();
    if (!box) throw new Error('no viewport');
    await page.mouse.move(box.x + box.width / 2, box.y + 60);
    let last = await topLineAttr(page);
    // The parse is still running at the first notch.
    expect(await total(page)).toBeLessThan(file.lines);
    for (let n = 0; n < 12; n += 1) {
      const down = n % 3 !== 2;
      // oxlint-disable-next-line no-await-in-loop
      await page.mouse.wheel(0, down ? 120 : -120);
      // Wait for a smooth scroll to end rather than a set time; the spec only reads the offset.
      // oxlint-disable-next-line no-await-in-loop
      await settled(page);
      // oxlint-disable-next-line no-await-in-loop
      const now = await topLineAttr(page);
      expect(Math.abs(now - last)).toBeLessThan(100);
      if (down) expect(now).toBeGreaterThanOrEqual(last);
      else expect(now).toBeLessThanOrEqual(last);
      last = now;
    }

    // Once parsed, End shows the last lines.
    await expect.poll(() => total(page), { timeout: 180_000 }).toBe(file.lines);
    await port(page).evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.press('End');
    await expect.poll(() => topLineAttr(page)).toBe(file.lines - 28);
    await expect(
      viewer(page).locator(`.viewer-row[data-line="${file.lines}"] .viewer-text`),
    ).toContainText(`{"n":${file.lines},`);
    expect(await scrollIntoViewCalls(page)).toBe(0);
  });

  test(`editor=${editor}: the page stays where it was scrolled while the file grows`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1280, height: 600 });
    await countScrollIntoView(page);
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const file = await openBigFile(page);
    await expect.poll(() => total(page), { timeout: 60_000 }).toBeGreaterThan(50_100);
    await scrollTo(page, 50_000);
    const y = await page.evaluate(async () => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      // The scroll's own event comes a frame later; listen after it.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await new Promise((resolve) => setTimeout(resolve, 100));
      const at = window.scrollY;
      const moves: number[] = [];
      Reflect.set(globalThis, 'windowMoves', moves);
      window.addEventListener('scroll', () => moves.push(window.scrollY));
      return at;
    });
    expect(y).toBeGreaterThan(0);
    await expect.poll(() => total(page), { timeout: 180_000 }).toBe(file.lines);
    expect(
      await page.evaluate(() => {
        const moves: unknown = Reflect.get(globalThis, 'windowMoves');
        return Array.isArray(moves) ? moves.length : -1;
      }),
    ).toBe(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
    expect(await scrollIntoViewCalls(page)).toBe(0);
  });
}

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: a file that starts with huge lines reaches its last line with End`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const file = await openHugeFirst(page);
    await expect.poll(() => total(page), { timeout: 90_000 }).toBe(file.lines);
    // The first record's rate said a few lines; the floor gave the rest room.
    expect(Number(await viewer(page).getAttribute('data-height'))).toBeGreaterThan(600);
    await port(page).evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.press('End');
    // The last screen starts 28 lines above the last, clear of a horizontal scrollbar.
    await expect.poll(() => topLineAttr(page)).toBe(file.lines - 28);
    await expect(
      viewer(page).locator(`.viewer-row[data-line="${file.lines}"] .viewer-text`),
    ).toContainText(`{"n":${file.lines},`);
  });
}

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: a file that ends with huge lines reaches its last line with End`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(`./?editor=${editor}&engine=isolate`);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    const file = await openHugeLast(page);
    await expect.poll(() => total(page), { timeout: 90_000 }).toBe(file.lines);
    await port(page).evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.press('End');
    // The last screen starts 28 lines above the last, clear of a horizontal scrollbar:
    // the short lines' last ones, then the three huge ones, cut to a page.
    await expect.poll(() => topLineAttr(page)).toBe(file.lines - 28);
    await expect(
      viewer(page).locator(`.viewer-row[data-line="${file.lines}"] .viewer-text`),
    ).toContainText(`{"n":${file.lines},`);
    await expect(
      viewer(page).locator(`.viewer-row[data-line="${file.lines - 3}"] .viewer-text`),
    ).toContainText(`{"n":${file.lines - 3},`);
  });
}
