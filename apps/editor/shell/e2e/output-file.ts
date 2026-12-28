// The output viewer's and the panels' E2E helpers: files made in the page and
// dropped on it, queries typed into the query box, the editor's Crash
// control, and the output viewer.
import type { JSHandle, Locator, Page } from '@playwright/test';
import { dropFile } from './drop.ts';
import { expect } from './fixtures.ts';

/**
 * What each line of a made file holds, line n counting from 1:
 * - `short`: `{"n":n}`, about 15 bytes;
 * - `wide`: `{"n":n,"level":"l<n>","k<n>":1}`, a new level and a new key on each line up
 *   to line 300, then level `l300` and key `k300` again;
 * - `errors`: `{"n":n}`, but line 3 isn't JSON and line 5 is an array;
 * - `long`: `{"n":n,"msg":"<n> x…"}`, a 200-character message unique to each line;
 * - `errors7`: `{"n":n}`, but line 7 isn't JSON;
 * - `bad`: no line is JSON.
 */
export type LineKind = 'short' | 'wide' | 'errors' | 'errors7' | 'long' | 'bad';

/** Makes a file of `lines` lines of `kind` in the page, in pieces, and drops it on the page. */
export async function openMade(
  page: Page,
  kind: LineKind,
  lines: number,
): Promise<{ id: string; size: number }> {
  const file: JSHandle<File> = await page.evaluateHandle(
    (want) => {
      const line = (n: number): string => {
        if (want.kind === 'wide') {
          const m = Math.min(n, 300);
          return `{"n":${n},"level":"l${m}","k${m}":1}`;
        }
        if (want.kind === 'long') return JSON.stringify({ n, msg: `${n} ${'x'.repeat(200)}` });
        if (want.kind === 'errors' && n === 3) return '{not json';
        if (want.kind === 'errors' && n === 5) return '[1,2]';
        if (want.kind === 'errors7' && n === 7) return 'line seven';
        if (want.kind === 'bad') return `not json ${n}`;
        return `{"n":${n}}`;
      };
      const parts: string[] = [];
      for (let from = 1; from <= want.lines; from += 10_000) {
        const chunk: string[] = [];
        for (let n = from; n < from + 10_000 && n <= want.lines; n += 1) chunk.push(line(n));
        parts.push(`${chunk.join('\n')}\n`);
      }
      return new File(parts, `${want.kind}.ndjson`);
    },
    { kind, lines },
  );
  const size = await file.evaluate((f) => f.size);
  const id = await dropFile(page, file);
  return { id, size };
}

/**
 * Types `text` into the query box and waits until the box has published it.
 * @returns The plan's id, from the box.
 */
export async function typeQuery(page: Page, text: string): Promise<string> {
  const box = page.locator('[data-query]');
  const before = await box.getAttribute('data-plan');
  await page.getByRole('textbox', { name: 'Query' }).fill(text);
  await expect(box).toHaveAttribute('data-state', 'valid');
  // A plan id, and not the one before: the box sets it once the pause publishes.
  let planId: string | null = null;
  await expect
    .poll(
      async () => {
        planId = await box.getAttribute('data-plan');
        return planId !== null && planId !== '' && planId !== before;
      },
      { message: `the query box published ${text}`, timeout: 10_000 },
    )
    .toBe(true);
  if (planId === null) throw new Error(`the query box published nothing for ${text}`);
  return planId;
}

export const output = (page: Page): Locator => page.locator('[data-viewer="output"]');
export const outputPort = (page: Page): Locator => output(page).locator('.viewer-port');
export const summary = (page: Page): Locator => page.locator('[data-panel="summary"]');
export const errorList = (page: Page): Locator => page.locator('[data-panel="errors"]');

/** Waits until the output is made from the whole file and has `lines` lines. */
export async function outputDone(page: Page, lines: number): Promise<void> {
  await expect(output(page)).toHaveAttribute('data-done', '', { timeout: 120_000 });
  await expect(output(page)).toHaveAttribute('data-total', String(lines), { timeout: 15_000 });
}

/**
 * Waits until the output's viewport has stopped moving, then until the viewer
 * has drawn for it. Only reads the offset.
 */
export async function outputSettled(page: Page): Promise<number> {
  const at = await outputPort(page).evaluate(async (el) => {
    let last = el.scrollTop;
    let still = 0;
    for (let frame = 0; frame < 300 && still < 6; frame += 1) {
      // oxlint-disable-next-line no-await-in-loop
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = el.scrollTop === last ? still + 1 : 0;
      last = el.scrollTop;
    }
    return last;
  });
  await expect(output(page)).toHaveAttribute('data-scroll-top', String(at), { timeout: 15_000 });
  return at;
}

/** Whether the row of output line `line` (1-based) shows whole inside the viewport, above any scrollbar. */
export async function rowShowsWhole(page: Page, line: number): Promise<boolean> {
  return outputPort(page).evaluate((el, want) => {
    const row = el.querySelector(`.viewer-row[data-line="${want}"]`);
    if (!row) return false;
    const port = el.getBoundingClientRect();
    const top = port.top + el.clientTop;
    const bottom = top + el.clientHeight;
    const r = row.getBoundingClientRect();
    return r.top >= top - 0.5 && r.bottom <= bottom + 0.5;
  }, line);
}

/** The editor's parts that a restart draws again. */
const EDITOR_PARTS = '[data-panel="summary"], [data-panel="errors"], [data-viewer="output"]';

/** A part's Crash control, once the page has enabled it. */
export async function pressCrash(page: Page, part: 'engine' | 'editor'): Promise<void> {
  const crash = page
    .getByRole('group', { name: part === 'engine' ? 'Engine' : 'Editor' })
    .locator('button[name="crash"]');
  await expect(crash).toBeEnabled({ timeout: 30_000 });
  await crash.click();
}

/**
 * Crashes the editor's isolate with the page's Crash control, and waits for
 * the kernel to start it again: the parts drawn before the crash are marked,
 * and it returns once every part is drawn by the new editor, so what a test
 * checks next comes from after the restart. With a query published, it also
 * waits until the new box has it (isoloop/web#539): its plan's id is the one
 * from before.
 */
export async function killEditor(page: Page): Promise<void> {
  const box = page.locator('[data-query]');
  const plan = await box.getAttribute('data-plan');
  // A locator, not querySelectorAll: the editor draws in a shadow root.
  const marked = await page
    .locator(EDITOR_PARTS)
    .evaluateAll((els) => els.map((el) => el.setAttribute('data-before-restart', '')).length);
  expect(marked).toBe(3);
  await pressCrash(page, 'editor');
  await expect(page.locator('[data-before-restart]')).toHaveCount(0, { timeout: 30_000 });
  await Promise.all(
    EDITOR_PARTS.split(', ').map((part) =>
      expect(page.locator(part)).toHaveCount(1, { timeout: 30_000 }),
    ),
  );
  if (plan !== null) await expect(box).toHaveAttribute('data-plan', plan, { timeout: 30_000 });
}
