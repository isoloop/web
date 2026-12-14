// The block control in every build (M9 A7c1, decisions 12 and 95): each part
// busy-loops for 3 s on the thread it runs on. A part blocked in an isolate
// or a worker leaves the page's main thread free; one on the main thread
// stops the page for those 3 s. Timed, so it runs in the `-load` projects.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

type Build = 'isoloop' | 'engine=main' | 'editor=main' | 'native' | 'native-workers';
const PATHS: Readonly<Record<Build, string>> = {
  isoloop: './',
  'engine=main': './?engine=main',
  'editor=main': './?editor=main',
  native: './native/',
  'native-workers': './native-workers/',
};
/** Whether each build runs each part on the page's main thread. */
const ON_MAIN: Readonly<Record<Build, { engine: boolean; editor: boolean }>> = {
  isoloop: { engine: false, editor: false },
  'engine=main': { engine: true, editor: false },
  'editor=main': { engine: false, editor: true },
  native: { engine: true, editor: true },
  'native-workers': { engine: false, editor: true },
};

/** The block's 3 s, less what timers may round off. */
const BLOCKED_MS = 2_500;
/** The longest a free main thread may stall here, with the page loading a file. */
const FREE_MS = 1_500;
const LINES = 500;

const made = (lines: number): string =>
  Array.from({ length: lines }, (_, i) => JSON.stringify({ n: i + 1 })).join('\n') + '\n';

/** An init script: the longest gap between ticks of a 20 ms timer, since the last reset. */
function gapMonitor(): void {
  const gaps = { max: 0, last: performance.now() };
  Reflect.set(globalThis, 'gaps', gaps);
  setInterval(() => {
    const now = performance.now();
    gaps.max = Math.max(gaps.max, now - gaps.last);
    gaps.last = now;
  }, 20);
}

const maxGap = (page: Page): Promise<number> =>
  page.evaluate(() => Number(Reflect.get(Reflect.get(globalThis, 'gaps'), 'max')));

const resetGap = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const gaps: unknown = Reflect.get(globalThis, 'gaps');
    if (typeof gaps !== 'object' || gaps === null) throw new Error('no gap monitor');
    Reflect.set(gaps, 'max', 0);
    Reflect.set(gaps, 'last', performance.now());
  });

const status = (page: Page) => page.getByRole('status');
const editorOf = (page: Page) => page.locator('[data-surface="editor"] [data-part="editor"]');
const block = (page: Page, part: 'engine' | 'editor') =>
  page
    .getByRole('group', { name: part === 'engine' ? 'Engine' : 'Editor' })
    .locator('button[name="block"]');

const BUILDS: readonly Build[] = [
  'isoloop',
  'engine=main',
  'editor=main',
  'native',
  'native-workers',
];

for (const build of BUILDS) {
  for (const part of ['engine', 'editor'] as const) {
    const onMain = ON_MAIN[build][part];

    test(`${build}: the ${part}'s block holds it for 3 s, ${onMain ? 'and the page with it' : 'and leaves the page free'}`, async ({
      page,
    }) => {
      await page.addInitScript(gapMonitor);
      await page.goto(PATHS[build]);
      await expect(status(page).locator('[data-engine]')).toHaveAttribute('data-engine', 'ready');
      await expect(editorOf(page).locator('output')).toHaveAttribute('data-engine', 'ready');
      await expect(block(page, part)).toBeEnabled();
      await resetGap(page);
      const t0 = Date.now();
      await block(page, part).click();
      // A file picked now waits for the blocked part: the engine to parse it, the editor to show it.
      await page
        .getByRole('region', { name: 'Files' })
        .locator('input[type=file]')
        .setInputFiles({
          name: 'block.ndjson',
          mimeType: 'application/x-ndjson',
          buffer: Buffer.from(made(LINES)),
        });
      const seen =
        part === 'engine'
          ? status(page).locator('[data-engine]')
          : editorOf(page).locator('output');
      await expect(seen).toHaveText(
        part === 'engine' ? `${LINES} lines, 100% parsed` : `ready, ${LINES} lines parsed`,
        { timeout: 15_000 },
      );
      expect(Date.now() - t0).toBeGreaterThanOrEqual(BLOCKED_MS);
      if (onMain) expect(await maxGap(page)).toBeGreaterThanOrEqual(BLOCKED_MS);
      else expect(await maxGap(page)).toBeLessThan(FREE_MS);
    });
  }
}
