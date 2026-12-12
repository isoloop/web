// The output viewer's and the panels' E2E helpers: files made in the page and
// opened on the bus, plans published on `query`, and the output viewer.
import type { Locator, Page } from '@playwright/test';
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

/** Makes a file of `lines` lines of `kind` in the page, in pieces, and publishes it on `file.opened`. */
export async function openMade(
  page: Page,
  kind: LineKind,
  lines: number,
): Promise<{ id: string; size: number }> {
  return page.evaluate(
    async (want) => {
      type Kernel = { publish(topic: unknown, value: unknown): Promise<void> };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
      const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
        kernel: Kernel;
        topics: Record<string, unknown> & { newFileId: () => string };
      };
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
      const file = new File(parts, `${want.kind}.ndjson`);
      const id = topics.newFileId();
      await kernel.publish(topics['fileOpened'], { id, name: file.name, size: file.size, file });
      return { id, size: file.size };
    },
    { kind, lines },
  );
}

/** Publishes `plan` on `query` with a fresh `planId`, as the query box does; returns the id. */
export async function publishPlan(page: Page, plan: Record<string, unknown>): Promise<string> {
  return page.evaluate(async (value) => {
    type Kernel = {
      publish(topic: unknown, value: unknown, opts?: { key?: string }): Promise<void>;
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: Kernel;
      topics: Record<string, unknown> & { newPlanId: () => string; CURRENT: string };
    };
    const planId = topics.newPlanId();
    await kernel.publish(topics['query'], { ...value, planId }, { key: topics.CURRENT });
    return planId;
  }, plan);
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

/**
 * Kills the editor's isolate, as a crash, and waits for the kernel to start
 * it again: the parts drawn before the kill are marked, and it returns once
 * every part is drawn by the new editor, so what a test checks next comes
 * from after the restart.
 */
export async function killEditor(page: Page): Promise<void> {
  // A locator, not querySelectorAll: the editor draws in a shadow root.
  const marked = await page
    .locator(EDITOR_PARTS)
    .evaluateAll((els) => els.map((el) => el.setAttribute('data-before-restart', '')).length);
  expect(marked).toBe(3);
  await page.evaluate(async () => {
    type Kernel = { inspect(): { kill(id: string): Promise<void> } };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel } = Reflect.get(globalThis, 'editorE2E') as { kernel: Kernel };
    await kernel.inspect().kill('editor');
  });
  await expect(page.locator('[data-before-restart]')).toHaveCount(0, { timeout: 30_000 });
  await Promise.all(
    EDITOR_PARTS.split(', ').map((part) =>
      expect(page.locator(part)).toHaveCount(1, { timeout: 30_000 }),
    ),
  );
}
