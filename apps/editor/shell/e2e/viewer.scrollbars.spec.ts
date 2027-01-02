// The input viewer with scrollbars that take room, as on a desktop without
// overlay scrollbars: Chromium, without the `--hide-scrollbars` Playwright
// starts it with. Dragging the vertical thumb only ever goes down, the last
// line shows whole above the horizontal scrollbar, after End too for files of
// 0, 1, 29, 30, 31 and 32 lines, whether the parse reports each in one record
// (30 lines fill the range exactly) or in several, a file that starts with
// huge lines reaches its last line, and a view scrolled right stays there
// while rows wait for their text.
import type { Page } from '@playwright/test';
import { LOCAL_BASES } from '../src/remotes.ts';
import { expect, test } from './fixtures.ts';
import {
  openBigFile,
  openHugeFirst,
  openTagged,
  port,
  setTop,
  settled,
  total,
  viewer,
} from './viewer-file.ts';

/** The numbers a scroll listener kept under `name` on the page. */
const kept = (page: Page, name: string): Promise<number[]> =>
  page.evaluate((key) => {
    const seen: unknown = Reflect.get(globalThis, key);
    return Array.isArray(seen) ? seen.map(Number) : [];
  }, name);

/** Pixels from line `line`'s top to the bottom of what the viewport shows, or -1 without its row. */
const roomBelow = (page: Page, line: number): Promise<number> =>
  port(page).evaluate((el, n) => {
    const row = el.querySelector(`.viewer-row[data-line="${n}"]`);
    if (!row) return -1;
    const bottom = el.getBoundingClientRect().top + el.clientTop + el.clientHeight;
    return bottom - row.getBoundingClientRect().top;
  }, line);

/** The horizontal scrollbar's height: what it takes off the viewport. */
const barHeight = (page: Page): Promise<number> =>
  port(page).evaluate(
    (el) => el.getBoundingClientRect().height - el.clientTop * 2 - el.clientHeight,
  );

/**
 * Sets the engine's clock, which decides how many records a small file's parse
 * is reported in (isoloop/web#498). `one`: a thousand times slower, so the
 * first slice reads the whole file, however slow the machine. `several`: only
 * counted, 8 ms further on at each read, so a 10 ms slice has time for one
 * batch of lines (16), whatever the real time.
 */
async function setRecords(page: Page, records: 'one' | 'several'): Promise<void> {
  const clock = records === 'one' ? 'now() / 1000' : '(reads += 1) * 8';
  const shim = `(() => {
  // The engine's worker only, not the page.
  if (globalThis.document) return;
  const now = performance.now.bind(performance);
  let reads = 0;
  performance.now = () => ${clock};
})();
`;
  await page.context().route(`${LOCAL_BASES.engine}remoteEntry.js`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: shim + (await response.text()) });
  });
}

/** Presses End, and waits until the viewport is at its range's end and the viewer has drawn there. */
async function pressEnd(page: Page): Promise<void> {
  await port(page).evaluate((el) => el.focus({ preventScroll: true }));
  await page.keyboard.press('End');
  await expect
    .poll(() => port(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeLessThan(1);
  await settled(page);
}

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

for (const editor of ['isolate', 'main'] as const) {
  test.describe(`editor=${editor}`, () => {
    test.beforeEach(async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'Only Chromium shows its scrollbars on request');
      await page.goto(`./?editor=${editor}&engine=isolate`);
      await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
        'data-engine',
        'ready',
      );
    });

    test('dragging the scrollbar down never goes back up', async ({ page }) => {
      test.setTimeout(240_000);
      const file = await openBigFile(page);
      await expect.poll(() => total(page), { timeout: 180_000 }).toBe(file.lines);
      await setTop(page, 0);
      await port(page).evaluate((el) => {
        const seen: number[] = [];
        Reflect.set(globalThis, 'dragTops', seen);
        el.addEventListener('scroll', () => seen.push(el.scrollTop));
      });
      const box = await port(page).boundingBox();
      if (!box) throw new Error('no viewport box');
      // On the thumb, below the arrow button at the scrollbar's top.
      const x = box.x + box.width - 9;
      let y = box.y + 22;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let step = 0; step < 400; step += 1) {
        y += 1;
        // oxlint-disable-next-line no-await-in-loop
        await page.mouse.move(x, y);
        // oxlint-disable-next-line no-await-in-loop
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      const tops = await kept(page, 'dragTops');
      const back = tops.filter((top, i) => i > 0 && top < (tops[i - 1] ?? 0));
      expect(tops.at(-1) ?? 0).toBeGreaterThan(0);
      expect(back).toEqual([]);
    });

    test('the last line shows whole above the horizontal scrollbar', async ({ page }) => {
      await openTagged(page, 'z'.repeat(400), 100);
      await expect.poll(() => total(page)).toBe(100);
      for (let i = 0; i < 3; i += 1) {
        // oxlint-disable-next-line no-await-in-loop
        await setTop(page, await port(page).evaluate((el) => el.scrollHeight));
      }
      const last = viewer(page).locator('.viewer-row[data-line="100"]');
      await expect(last.locator('.viewer-text')).toContainText('{"n":100,');
      // The horizontal scrollbar is there and takes room.
      expect(await barHeight(page)).toBeGreaterThan(2);
      expect(await roomBelow(page, 100)).toBeGreaterThanOrEqual(20);
    });

    for (const records of ['one', 'several'] as const)
      test(`after End, the last line shows whole above the scrollbar for any line count, parsed in ${records === 'one' ? 'one record' : 'several records'}`, async ({
        page,
      }) => {
        await setRecords(page, records);
        // The engine's clock is set as its remote loads.
        await page.reload();
        await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
          'data-engine',
          'ready',
        );
        /* oxlint-disable eslint/no-await-in-loop -- one file after the other, on one page */
        for (const lines of [0, 1, 29, 30, 31, 32]) {
          const id = await openTagged(page, 'z'.repeat(400), lines);
          await expect(viewer(page)).toHaveAttribute('data-file', id);
          await expect.poll(() => total(page)).toBe(lines);
          if (lines === 0) {
            await expect(viewer(page).locator('[data-lines]')).toHaveText('0 lines');
            await expect(viewer(page).locator('.viewer-row')).toHaveCount(0);
            continue;
          }
          // One record for the whole file: the range is its lines' own height.
          // A first record of part of it is a sample, which leaves more room.
          const height = Number(await viewer(page).getAttribute('data-height'));
          if (records === 'one' || lines === 1) expect(height).toBe(lines * 20);
          else expect(height).toBeGreaterThan(lines * 20);
          await pressEnd(page);
          const last = viewer(page).locator(`.viewer-row[data-line="${lines}"]`);
          await expect(last.locator('.viewer-text')).toContainText(`{"n":${lines},`);
          expect(await barHeight(page)).toBeGreaterThan(2);
          expect(await roomBelow(page, lines), `${lines} lines`).toBeGreaterThanOrEqual(20);
        }
        /* oxlint-enable eslint/no-await-in-loop */
      });

    test('a file that starts with huge lines reaches its last line with End', async ({ page }) => {
      test.setTimeout(120_000);
      const file = await openHugeFirst(page);
      await expect.poll(() => total(page), { timeout: 90_000 }).toBe(file.lines);
      await port(page).evaluate((el) => el.focus({ preventScroll: true }));
      await page.keyboard.press('End');
      const last = viewer(page).locator(`.viewer-row[data-line="${file.lines}"]`);
      await expect(last.locator('.viewer-text')).toContainText(`{"n":${file.lines},`);
      expect(await barHeight(page)).toBeGreaterThan(2);
      await expect.poll(() => roomBelow(page, file.lines)).toBeGreaterThanOrEqual(20);
    });

    test('a view scrolled right stays there while rows wait for their text', async ({ page }) => {
      await openTagged(page, 'z'.repeat(400), 20_000);
      await expect.poll(() => total(page), { timeout: 30_000 }).toBe(20_000);
      await expect(viewer(page).locator('.viewer-row[data-line="1"] .viewer-text')).toContainText(
        '{"n":1,',
      );
      const left = await port(page).evaluate((el) => {
        el.scrollLeft = 600;
        return el.scrollLeft;
      });
      expect(left).toBe(600);
      await port(page).evaluate((el) => {
        const seen: number[] = [];
        Reflect.set(globalThis, 'lefts', seen);
        el.addEventListener('scroll', () => seen.push(el.scrollLeft));
      });
      // The open file's line in the Files region pushes the viewer down: bring
      // it into the window, so the wheel lands on it.
      await port(page).evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 40));
      const box = await port(page).boundingBox();
      if (!box) throw new Error('no viewport box');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 100_000);
      await expect.poll(() => port(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(50_000);
      const shown = await viewer(page).getAttribute('data-top-line');
      await expect(
        viewer(page).locator(`.viewer-row[data-line="${shown}"] .viewer-text`),
      ).toContainText(`{"n":${shown},`);
      const lefts = await kept(page, 'lefts');
      expect(lefts.filter((l) => l !== 600)).toEqual([]);
      expect(await port(page).evaluate((el) => el.scrollLeft)).toBe(600);
    });
  });
}
