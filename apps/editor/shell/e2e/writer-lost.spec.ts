// The writer worker lost after the parse, with the engine on the main thread
// (`?engine=main` and plain native, isoloop/web#450): once an output page is
// asked for, the editor says the parse stopped, the input still pages, and
// opening the file again starts over through a new writer. The worker is lost
// either way a page can see it: a script error, which raises the worker's
// `error` event, or its end with no event at all (`close()` in the worker).
// A count query that runs into the loss leaves no count of 0 in the output
// (isoloop/web#503).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  killEditor,
  openMade,
  output,
  outputDone,
  outputPort,
  summary,
  typeQuery,
} from './output-file.ts';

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

/** Waits until output pages asked for from now on are answered, then checks line 1 shows nothing. */
async function lineOneIsBlank(page: Page): Promise<void> {
  // The viewer writes its count of replies when it draws, and a reply with no
  // lines draws nothing: a scroll of a pixel, with line 1 still in view, does.
  const replies = async (): Promise<number> => {
    await outputPort(page).evaluate((el) => {
      el.scrollTop = el.scrollTop === 0 ? 1 : 0;
    });
    return Number(await output(page).getAttribute('data-page-replies'));
  };
  const before = await replies();
  // The second reply after this was asked for after it.
  await expect.poll(replies, { timeout: 15_000 }).toBeGreaterThan(before + 1);
  await expect(row(page, 'output', 1)).toHaveText('');
}

test('native: a count that ran into the loss shows no count when line 1 loads again', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('./native/');
  await openMade(page, 'short', LINES);
  await outputDone(page, LINES);
  // Far enough down, a block of 200 lines at a time, that line 1 is dropped (KEEP_BLOCKS).
  for (let line = 201; line <= 16_001; line += 200) {
    // oxlint-disable-next-line no-await-in-loop -- one block after another
    await outputPort(page).evaluate(
      (el, top) => {
        el.scrollTop = top;
      },
      (line - 1) * 20,
    );
    // oxlint-disable-next-line no-await-in-loop
    await expect(row(page, 'output', line)).toHaveText(`{"n":${line}}`);
  }
  await loseWriter(page, 'close');
  await typeQuery(page, '| count');
  await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'failed');
  await outputPort(page).evaluate((el) => {
    el.scrollTop = 0;
  });
  await lineOneIsBlank(page);
  await expect(summary(page)).toContainText(LINES.toLocaleString('en'));
  // The file opened again has the count.
  await openMade(page, 'short', 300);
  await outputDone(page, 1);
  await expect(row(page, 'output', 1)).toHaveText('{"count":300}');
});

/** 300 lines parsed with the engine on the main thread and the editor in an isolate, which can restart. */
async function openInIsolate(page: Page): Promise<void> {
  await page.goto('./?editor=isolate&engine=main');
  await openMade(page, 'short', 300);
  await outputDone(page, 300);
}

test('engine=main: a count that ran into the loss shows no count once the editor restarts', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openInIsolate(page);
  await loseWriter(page, 'close');
  await typeQuery(page, '| count');
  await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'failed');
  await killEditor(page);
  await lineOneIsBlank(page);
});

test('engine=main: a count made before the loss stays once the editor restarts', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openInIsolate(page);
  await typeQuery(page, '| count');
  await outputDone(page, 1);
  await loseWriter(page, 'close');
  await killEditor(page);
  await expect(row(page, 'output', 1)).toHaveText('{"count":300}');
});
