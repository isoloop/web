// The input viewer's E2E helpers: a 200 MB file made in the page and dropped
// on it, and scrolling the viewer to a line.
import type { JSHandle, Locator, Page } from '@playwright/test';
import { dropFile } from './drop.ts';
import { expect } from './fixtures.ts';

/** About 200 MB of NDJSON, built in 1 MB pieces so the page never holds one 200 MB string. */
export const TARGET_BYTES = 200 * 1024 * 1024;
/** The bus's cap on a record or a reply. */
export const MAX_REPLY_BYTES = 256 * 1024;

export type Opened = { size: number; lines: number };

/** Drops the file a page-side builder made, and returns its size and lines. */
async function dropMade(
  page: Page,
  made: JSHandle<{ file: File; lines: number }>,
): Promise<Opened & { id: string }> {
  const file = await made.evaluateHandle((m) => m.file);
  const lines = await made.evaluate((m) => m.lines);
  const size = await file.evaluate((f) => f.size);
  const id = await dropFile(page, file);
  return { id, size, lines };
}

/** Builds the file in the page and drops it on the page. Line n holds `"n":<n>`. */
export async function openBigFile(page: Page): Promise<Opened> {
  const made = await page.evaluateHandle((target) => {
    const levels = ['info', 'warn', 'error'];
    const services = ['api', 'auth', 'billing', 'search'];
    const parts: Blob[] = [];
    let size = 0;
    let n = 0;
    while (size < target) {
      const chunk: string[] = [];
      let bytes = 0;
      while (bytes < 1024 * 1024) {
        n += 1;
        const line = JSON.stringify({
          n,
          ts: 1_700_000_000_000 + n,
          level: levels[n % 3],
          service: services[n % 4],
          msg: `request ${n} handled in ${n % 97} ms ${'x'.repeat(80)}`,
        });
        chunk.push(line);
        bytes += line.length + 1;
      }
      const blob = new Blob([`${chunk.join('\n')}\n`]);
      parts.push(blob);
      size += blob.size;
    }
    return { file: new File(parts, 'big.ndjson'), lines: n };
  }, TARGET_BYTES);
  const { size, lines } = await dropMade(page, made);
  return { size, lines };
}

/** Bytes in each of the huge lines `openHugeFirst` starts with. */
export const HUGE_LINE_BYTES = 4 * 1024 * 1024;

/**
 * Drops a file of 3 lines of 4 MiB and 300,000 lines of 100 bytes, the
 * huge ones first (the first record's rate says the file is a few lines
 * long) or last (it says the file is all short lines).
 */
async function openHuge(page: Page, first: boolean): Promise<Opened> {
  const made = await page.evaluateHandle(
    ({ huge, hugeFirst }) => {
      // Line n as `{"n":n,"p":"x…"}` of `bytes` bytes, its newline included.
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page, which has only this scope
      const line = (n: number, bytes: number) => {
        const head = `{"n":${n},"p":"`;
        return `${head}${'x'.repeat(bytes - head.length - 3)}"}\n`;
      };
      const parts: string[] = [];
      let n = 0;
      const huges = () => {
        for (let i = 0; i < 3; i += 1) parts.push(line((n += 1), huge));
      };
      if (hugeFirst) huges();
      for (let piece = 0; piece < 30; piece += 1) {
        const chunk: string[] = [];
        for (let i = 0; i < 10_000; i += 1) chunk.push(line((n += 1), 100));
        parts.push(chunk.join(''));
      }
      if (!hugeFirst) huges();
      return {
        file: new File(parts, hugeFirst ? 'huge-first.ndjson' : 'huge-last.ndjson'),
        lines: n,
      };
    },
    { huge: HUGE_LINE_BYTES, hugeFirst: first },
  );
  const { size, lines } = await dropMade(page, made);
  return { size, lines };
}

/** A file of 3 lines of 4 MiB, then 300,000 lines of 100 bytes. */
export const openHugeFirst = (page: Page): Promise<Opened> => openHuge(page, true);
/** The reverse: 300,000 lines of 100 bytes, then 3 lines of 4 MiB. */
export const openHugeLast = (page: Page): Promise<Opened> => openHuge(page, false);

export const viewer = (page: Page): Locator => page.locator('[data-viewer="input"]');
export const total = async (page: Page): Promise<number> =>
  Number(await viewer(page).getAttribute('data-total'));

export const port = (page: Page): Locator => viewer(page).locator('.viewer-port');

/** Sets the viewport's offset and waits until the viewer has drawn for it. */
export async function setTop(page: Page, top: number): Promise<number> {
  const at = await port(page).evaluate((el, want) => {
    el.scrollTop = want;
    return el.scrollTop;
  }, top);
  await expect(viewer(page)).toHaveAttribute('data-scroll-top', String(at), { timeout: 15_000 });
  return at;
}

/**
 * Waits until the viewport's offset has stopped moving (a smooth scroll can
 * run on after the key or the wheel), then until the viewer has drawn for
 * it. Only reads the offset; nothing here sets it.
 * @returns The offset it settled at.
 */
export async function settled(page: Page): Promise<number> {
  const at = await port(page).evaluate(async (el) => {
    let last = el.scrollTop;
    let still = 0;
    // Six frames in a row at the same offset, within 5 s.
    for (let frame = 0; frame < 300 && still < 6; frame += 1) {
      // oxlint-disable-next-line no-await-in-loop
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = el.scrollTop === last ? still + 1 : 0;
      last = el.scrollTop;
    }
    return last;
  });
  await expect(viewer(page)).toHaveAttribute('data-scroll-top', String(at), { timeout: 15_000 });
  return at;
}

const topLineNow = async (page: Page): Promise<number> =>
  Number(await viewer(page).getAttribute('data-top-line'));

/**
 * Scrolls so `line` (1-based) is at the top, and waits for it to show its
 * own text. The range follows bytes (decision 86), so the offset is found by
 * halving: the line an offset shows never changes once that line is parsed.
 */
export async function scrollTo(page: Page, line: number): Promise<void> {
  let lo = 0;
  let hi = await port(page).evaluate((el) => el.scrollHeight - el.clientHeight);
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    // oxlint-disable-next-line no-await-in-loop
    await setTop(page, mid);
    // oxlint-disable-next-line no-await-in-loop
    if ((await topLineNow(page)) < line) lo = mid;
    else hi = mid;
  }
  await setTop(page, hi);
  if ((await topLineNow(page)) !== line) await setTop(page, lo);
  expect(await topLineNow(page)).toBe(line);
  const row = viewer(page).locator(`.viewer-row[data-line="${line}"]`);
  await expect(row.locator('.viewer-text')).toContainText(`{"n":${line},`, { timeout: 15_000 });
}

/**
 * The 1-based line whose row holds the viewport's top edge, by where the page
 * draws it, or -1. `data-top-line` is the line at the edge itself, so this
 * reads there too: any further down, and a row that ends in between gives the
 * next line. The thousandth of a pixel covers float error in the rects, and is
 * finer than any engine's layout step.
 */
export async function lineAtTop(page: Page): Promise<number> {
  return port(page).evaluate((el) => {
    const top = el.getBoundingClientRect().top + el.clientTop + 0.001;
    for (const row of el.querySelectorAll('.viewer-row[data-line]')) {
      const r = row.getBoundingClientRect();
      if (r.top <= top && top < r.bottom) return Number(row.getAttribute('data-line'));
    }
    return -1;
  });
}

/**
 * Drops a small file of `lines` lines, every one 100 bytes, its newline
 * included. Its scroll range is its lines' own height and an offset shows the
 * same line however many progress records the parse sends it in.
 */
export async function openEven(page: Page, lines: number): Promise<void> {
  const made = await page.evaluateHandle((want) => {
    const text = Array.from({ length: want }, (_, i) => {
      const head = `{"n":${i + 1},"p":"`;
      return `${head}${'x'.repeat(100 - head.length - 3)}"}\n`;
    });
    return { file: new File(text, 'even.ndjson'), lines: want };
  }, lines);
  await dropMade(page, made);
}

/** How many pixels of line `line`'s row show below the viewport's top edge. */
export async function shownBelowTop(page: Page, line: number): Promise<number> {
  return port(page).evaluate((el, n) => {
    const row = el.querySelector(`.viewer-row[data-line="${n}"]`);
    if (!row) return -1;
    return row.getBoundingClientRect().bottom - el.getBoundingClientRect().top - el.clientTop;
  }, line);
}

/**
 * Drops a small file: `lines` lines, line n holding
 * `{"n":<n>,"f":"<tag>"}`, or an empty file for 0.
 * @returns The id the page opened it with.
 */
export async function openTagged(page: Page, tag: string, lines: number): Promise<string> {
  const made = await page.evaluateHandle(
    (want) => {
      const text = Array.from({ length: want.lines }, (_, i) =>
        JSON.stringify({ n: i + 1, f: want.tag, msg: 'y'.repeat(60) }),
      );
      // Named by the tag's first characters: the Files region shows the name,
      // and a 400-character one would widen the page (#460).
      const file = new File(
        want.lines === 0 ? [] : [`${text.join('\n')}\n`],
        `${want.tag.slice(0, 16)}.ndjson`,
      );
      return { file, lines: want.lines };
    },
    { tag, lines },
  );
  return (await dropMade(page, made)).id;
}
