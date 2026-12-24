// The writer worker lost after the parse, with the engine on the main thread
// (`?engine=main` and plain native, isoloop/web#450): once an output page is
// asked for, the editor says the parse stopped, the input still pages, and
// opening the file again starts over through a new writer. The worker is lost
// either way a page can see it: a script error, which raises the worker's
// `error` event, or its end with no event at all (`close()` in the worker).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { openMade, output, outputDone, outputPort } from './output-file.ts';

const LINES = 20_000;
const editor = (page: Page) => page.locator('[data-surface="editor"] [data-part="editor"]');
const row = (page: Page, of: 'input' | 'output', line: number) =>
  page.locator(`[data-viewer="${of}"] .viewer-row[data-line="${line}"] .viewer-text`);

/** An init script: notes the writer worker's `error` event, heard before the page's own listener. */
function noteWriterError(): void {
  globalThis.Worker = class extends Worker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      // Only the writer's: a worker the page tries at its start may fail by design.
      if (String(url).includes('/writer.worker-'))
        this.addEventListener('error', () => Reflect.set(globalThis, 'writerError', true));
    }
  };
}

/** Loses the page's writer worker, from inside it, and waits until it's lost. */
async function loseWriter(page: Page, how: 'error' | 'close'): Promise<void> {
  const writer = page.workers().find((w) => /\/writer\.worker-[\w-]+\.js$/.test(w.url()));
  if (!writer) throw new Error('the page has no writer worker');
  // In a task of its own, so the call that asks for it is answered first.
  await writer.evaluate((way) => {
    setTimeout(() => {
      if (way === 'close') self.close();
      else throw new Error('the writer failed, for the test');
    }, 50);
  }, how);
  if (how === 'close') await expect.poll(() => page.workers().includes(writer)).toBe(false);
  else await page.waitForFunction(() => Reflect.get(globalThis, 'writerError') === true);
}

for (const [build, path] of [
  ['engine=main', './?engine=main'],
  ['native', './native/'],
] as const)
  for (const how of ['error', 'close'] as const)
    test(`${build}: says so when the writer worker is lost after the parse (${how})`, async ({
      page,
    }) => {
      await page.addInitScript(noteWriterError);
      await page.goto(path);
      await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
        'data-engine',
        'ready',
      );
      await openMade(page, 'short', LINES);
      await outputDone(page, LINES);
      await expect(row(page, 'output', 1)).toHaveText('{"n":1}');
      await loseWriter(page, how);

      // Lines the output viewer hasn't loaded.
      await outputPort(page).evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'failed');
      await expect(editor(page).getByRole('alert')).toHaveText(
        'The parse stopped on an error. Open the file again to start over.',
      );
      await page.locator('[data-viewer="input"] .viewer-port').evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect(row(page, 'input', LINES)).toHaveText(`{"n":${LINES}}`);

      await openMade(page, 'short', 300);
      await outputDone(page, 300);
      await expect(output(page).locator('.viewer-text').first()).toHaveText('{"n":1}');
      await expect(editor(page).locator('output')).not.toHaveAttribute('data-blocked');
      await expect(editor(page).getByRole('alert')).toHaveCount(0);
    });
