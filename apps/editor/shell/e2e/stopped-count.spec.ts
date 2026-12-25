// What the output shows after the parse stops on an error while a query is
// still reading the file (isoloop/web#508): no lines for a count, whose
// number covers only part of the file, and the lines made so far for a plain
// query. With the engine on the main thread nothing restarts it, so its Crash
// control stops the parse (decision 93). In an isolate a read that fails stops
// it, and a crash after that starts the engine, and the count, again. The
// engine's reads are slowed, so the stop always comes with the count under way
// and its line on the page.
import { appendFile, writeFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { openMade, output, outputDone, pressCrash, summary, typeQuery } from './output-file.ts';

/** About 13 MB of `long` lines, which the engine reads in pieces of 1 MB. */
const LINES = 60_000;
const READ_MS = 500;

const lineOne = (page: Page) => output(page).locator('.viewer-row[data-line="1"] .viewer-text');
const heading = (page: Page) => output(page).locator('.viewer-head [data-lines]');
const editor = (page: Page) => page.locator('[data-surface="editor"] [data-part="editor"]');

/** A line of the file written to disk. */
const line = (n: number): string => `${JSON.stringify({ n, msg: 'x'.repeat(200) })}\n`;

/** Opens a build whose page can slow its reads of files ({@link slowReads}). */
async function open(page: Page, path: string): Promise<void> {
  await page.addInitScript((ms) => {
    // oxlint-disable-next-line typescript/unbound-method -- called on the blob below
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function arrayBuffer(this: Blob) {
      if (document.documentElement.dataset['slowReads'] !== undefined)
        await new Promise((resolve) => setTimeout(resolve, ms));
      return read.call(this);
    };
  }, READ_MS);
  await page.goto(path);
}

/** Slows the page's reads of files from now on, or stops slowing them. */
const slowReads = (page: Page, on: boolean) =>
  page.evaluate((slow) => {
    if (slow) document.documentElement.dataset['slowReads'] = '';
    else delete document.documentElement.dataset['slowReads'];
  }, on);

/** Waits until a count of part of the file is on the page. */
async function partialCount(page: Page): Promise<void> {
  await expect(lineOne(page)).toHaveText(/^\{"count":\d+\}$/);
  await expect(heading(page)).toHaveText('1 lines');
  await expect(output(page)).not.toHaveAttribute('data-done');
}

/** Types `| count`, with the page's reads slowed, and waits for a partial count. */
async function counting(page: Page): Promise<void> {
  await slowReads(page, true);
  await typeQuery(page, '| count');
  await partialCount(page);
}

async function stopped(page: Page): Promise<void> {
  await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'failed');
  await expect(editor(page).getByRole('alert')).toContainText('The parse stopped on an error.');
}

/** Long enough for the page the viewer asks for after a stop to be answered: nothing shows when it is. */
const afterStopPage = (page: Page) => page.waitForTimeout(1_000);

async function showsNoCount(page: Page): Promise<void> {
  await expect(heading(page)).toHaveText('Lines not shown');
  await expect(output(page)).toHaveAttribute('data-unavailable', 'incomplete_aggregate');
  await expect(output(page)).toHaveAttribute('data-height', '0');
  await expect(output(page).locator('.viewer-row')).toHaveCount(0);
  // No message of its own, and the summary still has the parse's counts.
  await expect(output(page).locator('.viewer-notice')).toHaveCount(0);
  await expect(summary(page)).toHaveAttribute('data-records', String(LINES));
}

for (const [build, path] of [
  ['native', './native/'],
  ['engine=main', './?engine=main'],
] as const)
  test(`${build}: a count the engine's crash stops partway shows no lines, until the file is opened again`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await counting(page);
    await pressCrash(page, 'engine');
    await stopped(page);
    await showsNoCount(page);

    await slowReads(page, false);
    await openMade(page, 'long', LINES);
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText(`{"count":${LINES}}`);
    await expect(heading(page)).toHaveText('1 lines');
    // A count of the whole file stays when the parse stops after it.
    await pressCrash(page, 'engine');
    await stopped(page);
    await afterStopPage(page);
    await expect(lineOne(page)).toHaveText(`{"count":${LINES}}`);
    await expect(heading(page)).toHaveText('1 lines');
  });

test('native: a count stopped before the page hears of it leaves none of the last query’s lines', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, './native/');
  await slowReads(page, true);
  await openMade(page, 'long', LINES);
  await expect(lineOne(page)).toHaveText(/^\{"n":1,/);
  // The next read waits until the query is sent, so its plan takes over right
  // after a record of the plan before. The count's first read presses Crash:
  // the parse stops within the 100 ms before the count's first record is due.
  const crash = page.getByRole('group', { name: 'Engine' }).locator('button[name="crash"]');
  const release = await crash.evaluateHandle((button) => {
    const read = Blob.prototype.arrayBuffer;
    let letGo = (): void => {};
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    let reads = 0;
    Blob.prototype.arrayBuffer = async function arrayBuffer(this: Blob) {
      reads += 1;
      if (reads === 1) await held;
      if (reads === 2 && button instanceof HTMLElement) button.click();
      return read.call(this);
    };
    delete document.documentElement.dataset['slowReads'];
    return letGo;
  });
  const plan = await typeQuery(page, '| count');
  await expect(heading(page)).toHaveText(/^[1-9][\d,]* lines$/);
  await release.evaluate((letGo) => letGo());
  await stopped(page);
  // The record of the stop names the plan before.
  await expect(output(page)).not.toHaveAttribute('data-plan', plan);
  await expect(heading(page)).toHaveText('Lines not shown');
  await expect(output(page)).toHaveAttribute('data-unavailable', 'incomplete_aggregate');
  await expect(output(page).locator('.viewer-row')).toHaveCount(0);
});

test('native: output over the memory cap draws no rows while the file is still being parsed', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await open(page, './native/');
  await typeQuery(page, '| count by msg');
  // The reads slow down once the output is over the cap, about three quarters
  // of the way through, so the parse is still going on for the checks.
  const over = output(page).evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        const seen = new MutationObserver(() => {
          if (el.getAttribute('data-unavailable') !== 'over_memory_cap') return;
          seen.disconnect();
          document.documentElement.dataset['slowReads'] = '';
          resolve();
        });
        seen.observe(el, { attributes: true });
      }),
  );
  await openMade(page, 'long', 350_000);
  await over;
  await expect(heading(page)).toHaveText('Lines not shown');
  expect(await output(page).locator('.viewer-row').count()).toBe(0);
  await expect(output(page)).not.toHaveAttribute('data-done');
});

test('native: a count shows no lines when the file changes on disk partway', async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName === 'firefox', 'Firefox reads on in a file that changed');
  test.setTimeout(120_000);
  const path = info.outputPath('growing.ndjson');
  await writeFile(path, Array.from({ length: LINES }, (_, i) => line(i + 1)).join(''));
  await open(page, './native/');
  await page.getByRole('region', { name: 'Files' }).locator('input[type=file]').setInputFiles(path);
  await outputDone(page, LINES);
  await counting(page);
  await appendFile(path, line(LINES + 1));
  await stopped(page);
  await showsNoCount(page);
});

test('native: a plain query keeps the lines it made before the parse stopped', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, './native/');
  await openMade(page, 'long', LINES);
  await outputDone(page, LINES);
  await slowReads(page, true);
  const plan = await typeQuery(page, '| fields n');
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await expect(lineOne(page)).toHaveText('{"n":1}');
  await expect(output(page)).not.toHaveAttribute('data-done');
  await pressCrash(page, 'engine');
  await stopped(page);
  await expect(heading(page)).toHaveText(/^[1-9][\d,]* lines$/);
  await afterStopPage(page);
  await expect(lineOne(page)).toHaveText('{"n":1}');
  await expect(heading(page)).toHaveText(/^[1-9][\d,]* lines$/);
  await expect(output(page)).not.toHaveAttribute('data-unavailable');
});

test('isoloop: a count a failed read stops partway shows no lines, and is made again once the engine restarts', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('./');
  await openMade(page, 'long', LINES);
  await outputDone(page, LINES);
  // The page's workers, the engine's among them: a restarted engine gets a new one, which reads as usual.
  const reads = (how: 'slow' | 'fail') =>
    Promise.all(
      page.workers().map((w) =>
        w.evaluate(
          ({ fail, ms }) => {
            // oxlint-disable-next-line typescript/unbound-method -- called on the blob below
            const read = Blob.prototype.arrayBuffer;
            Blob.prototype.arrayBuffer = async function arrayBuffer(this: Blob) {
              if (fail) throw new DOMException('the file changed', 'NotReadableError');
              await new Promise((resolve) => setTimeout(resolve, ms));
              return read.call(this);
            };
          },
          { fail: how === 'fail', ms: READ_MS },
        ),
      ),
    );
  await reads('slow');
  await typeQuery(page, '| count');
  await partialCount(page);
  await reads('fail');
  await stopped(page);
  await showsNoCount(page);

  await pressCrash(page, 'engine');
  await outputDone(page, 1);
  await expect(lineOne(page)).toHaveText(`{"count":${LINES}}`);
  await expect(heading(page)).toHaveText('1 lines');
  await expect(output(page)).not.toHaveAttribute('data-unavailable');
});
