// What the output shows after the parse stops on an error while a query is
// still reading the file (isoloop/web#508): no lines for a count, whose
// number covers only part of the file, and the lines made so far for a plain
// query. With the engine on the main thread nothing restarts it, so its Crash
// control stops the parse (decision 93). In an isolate a read that fails stops
// it, and a crash after that starts the engine, and the count, again. The
// engine's reads are slowed, so the stop always comes with the count under way
// and its line on the page. The stop can also come later, before the first
// slice of the next query or of a restarted engine: the count goes then too.
import { appendFile, writeFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  killEditor,
  openMade,
  output,
  outputDone,
  pressCrash,
  summary,
  typeQuery,
} from './output-file.ts';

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

/** Writes a file of LINES lines to `path`, and picks it on the page `goto` opens. */
async function openDisk(page: Page, path: string, goto: () => Promise<unknown>): Promise<void> {
  await writeFile(path, Array.from({ length: LINES }, (_, i) => line(i + 1)).join(''));
  await goto();
  await page.getByRole('region', { name: 'Files' }).locator('input[type=file]').setInputFiles(path);
  await outputDone(page, LINES);
}

/**
 * Slows the reads of the page's workers, the engine's among them, or makes
 * them fail. A restarted engine gets a new worker, which reads as usual.
 */
const workerReads = (page: Page, how: 'slow' | 'fail') =>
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

/**
 * Drops the engine's page replies that have `text` in them, as if it crashed
 * before it sent them: with real timing that moment is too short to hit
 * (isoloop/web#520). In native + worker a restarted engine gets a new worker,
 * which sends as usual. In the default build the bus's worker drops them too,
 * so it goes on after the engine restarts.
 */
const dropReplies = (page: Page, text: string) =>
  Promise.all(
    page.workers().map((w) =>
      w.evaluate((want) => {
        Reflect.set(globalThis, 'dropped', 0);
        // A worker's own postMessage (native + worker), and a port's (the bus).
        for (const target of [globalThis, MessagePort.prototype]) {
          const post: unknown = Reflect.get(target, 'postMessage');
          if (typeof post !== 'function') continue;
          Reflect.set(target, 'postMessage', function drop(this: unknown, ...args: unknown[]) {
            let sent = '';
            try {
              sent = JSON.stringify(args[0]) ?? '';
            } catch {
              // Not a page reply: those are plain data.
            }
            if (sent.includes('"lines":[') && sent.includes(want)) {
              Reflect.set(globalThis, 'dropped', Number(Reflect.get(globalThis, 'dropped')) + 1);
              return;
            }
            Reflect.apply(post, this ?? globalThis, args);
          });
        }
      }, text),
    ),
  );

/** How many replies {@link dropReplies} has dropped. */
const dropped = async (page: Page): Promise<number> => {
  const each = await Promise.all(
    page.workers().map((w) => w.evaluate(() => Number(Reflect.get(globalThis, 'dropped') ?? 0))),
  );
  return each.reduce((a, b) => a + b, 0);
};

/** The final count of LINES lines, as a page reply's JSON has it. */
const FINAL_COUNT = JSON.stringify(`{"count":${LINES}}`);

/** Types `| count` and waits until it's whole, its final line dropped on the way. */
async function finalCountDropped(page: Page): Promise<void> {
  await dropReplies(page, FINAL_COUNT);
  await typeQuery(page, '| count');
  await outputDone(page, 1);
  await expect.poll(() => dropped(page)).toBeGreaterThan(0);
  await expect(lineOne(page)).toHaveText('');
}

/** Ends the engine's writer worker, as a browser short of memory can. */
async function loseWriter(page: Page): Promise<void> {
  const writer = page.workers().findLast((w) => /\/writer\.worker-/.test(w.url()));
  if (!writer) throw new Error('no writer worker on the page');
  await writer.evaluate(() => void setTimeout(() => self.close(), 0));
  await expect.poll(() => page.workers().includes(writer)).toBe(false);
}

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

test('native: output over the memory cap draws no rows while the file is still being parsed', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await open(page, './native/');
  await typeQuery(page, '| count by msg');
  // The reads slow down at 200,000 lines, well before the cap, so the parse is
  // still going on when the page says the output is over it, and for the checks.
  const slowed = output(page).evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        const seen = new MutationObserver(() => {
          if (Number(el.getAttribute('data-total')) < 200_000) return;
          seen.disconnect();
          document.documentElement.dataset['slowReads'] = '';
          resolve();
        });
        seen.observe(el, { attributes: true });
      }),
  );
  await openMade(page, 'long', 350_000);
  await slowed;
  await expect(output(page)).toHaveAttribute('data-unavailable', 'over_memory_cap', {
    timeout: 60_000,
  });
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
  await openDisk(page, path, () => open(page, './native/'));
  await counting(page);
  await appendFile(path, line(LINES + 1));
  await stopped(page);
  await showsNoCount(page);
});

for (const [build, path] of [
  ['native', './native/'],
  ['engine=main', './?engine=main'],
] as const)
  for (const query of ['| fields n', '| count by n'])
    test(`${build}: a partial count goes when the writer is lost and "${query}" stops on it`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await open(page, path);
      await openMade(page, 'long', LINES);
      await outputDone(page, LINES);
      await counting(page);
      // A count needs no writer, so it goes on; the next query's first slice meets the loss.
      await loseWriter(page);
      await expect(output(page)).not.toHaveAttribute('data-done');
      await typeQuery(page, query);
      await stopped(page);
      await showsNoCount(page);
    });

test('native: a whole count and a plain query’s lines stay when the writer is lost and the next query stops on it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, './native/');
  for (const [query, lines, first] of [
    ['| count', 1, `{"count":${LINES}}`],
    ['| fields n', LINES, '{"n":1}'],
  ] as const) {
    // oxlint-disable eslint/no-await-in-loop -- one after the other, on one page
    await typeQuery(page, query);
    await openMade(page, 'long', LINES);
    await outputDone(page, lines);
    await expect(lineOne(page)).toHaveText(first);
    await loseWriter(page);
    await typeQuery(page, '| count by n');
    await stopped(page);
    await afterStopPage(page);
    await expect(lineOne(page)).toHaveText(first);
    await expect(heading(page)).toHaveText(`${lines.toLocaleString('en')} lines`);
    await expect(output(page)).not.toHaveAttribute('data-unavailable');
    // oxlint-enable eslint/no-await-in-loop
  }
});

test('native: a partial count goes when the file changes on disk before the next query’s first slice', async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName === 'firefox', 'Firefox reads on in a file that changed');
  test.setTimeout(120_000);
  const path = info.outputPath('growing.ndjson');
  await openDisk(page, path, () => open(page, './native/'));
  await counting(page);
  const counted = await output(page).getAttribute('data-plan');
  await typeQuery(page, '| count by n');
  await appendFile(path, line(LINES + 1));
  await stopped(page);
  await showsNoCount(page);
  // The new query made nothing: the output is still the count's.
  expect(await output(page).getAttribute('data-plan')).toBe(counted);
});

test('isoloop: a partial count goes when the file changes on disk before the restarted engine reads it', async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName === 'firefox', 'Firefox reads on in a file that changed');
  test.setTimeout(120_000);
  const path = info.outputPath('growing.ndjson');
  await openDisk(page, path, () => page.goto('./'));
  await workerReads(page, 'slow');
  await typeQuery(page, '| count');
  await partialCount(page);
  await pressCrash(page, 'engine');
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
  await workerReads(page, 'slow');
  await typeQuery(page, '| count');
  await partialCount(page);
  await workerReads(page, 'fail');
  await stopped(page);
  await showsNoCount(page);

  await pressCrash(page, 'engine');
  await outputDone(page, 1);
  await expect(lineOne(page)).toHaveText(`{"count":${LINES}}`);
  await expect(heading(page)).toHaveText('1 lines');
  await expect(output(page)).not.toHaveAttribute('data-unavailable');
});

// An engine in a worker is started again after a crash, three times: the
// fourth in a row leaves it down until a reload (decision 97). It can't say
// so on `parse.progress`, so the page does (isoloop/web#526).
const engineDown = (page: Page) =>
  expect(page.locator('.status-bar [data-failure="engine"]')).toHaveText(
    'The engine stopped: the crash control ended its worker',
  );

/**
 * The editor's one message for an engine that is down, and none from its
 * viewers (isoloop/web#533). Its top line says the engine stopped too.
 */
async function saysReload(page: Page): Promise<void> {
  await expect(editor(page).getByRole('alert')).toHaveText(
    'The engine stopped. Reload the page to start it again.',
  );
  // The lines of the file open when it stopped, whatever is opened after.
  const top = editor(page).locator('output');
  await expect(top).toHaveText(`stopped, ${LINES} lines parsed`);
  await expect(top).toHaveAttribute('data-engine', 'stopped');
  await expect(page.locator('[data-unanswered]')).toHaveCount(0);
}

/** Longer than a page request waits for its reply: one left waiting has failed since. */
const afterTimeout = (page: Page) => page.waitForTimeout(6_000);

const VIEWERS = ['input', 'output'] as const;
const viewer = (page: Page, of: (typeof VIEWERS)[number]) => page.locator(`[data-viewer="${of}"]`);

/** Scrolls both viewers to their ends. */
const toEnds = (page: Page) =>
  Promise.all(
    VIEWERS.map((of) =>
      viewer(page, of)
        .locator('.viewer-port')
        .evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        }),
    ),
  );

/** Page requests both viewers have had an answer to, or none in time. */
const requests = (page: Page) =>
  Promise.all(
    VIEWERS.map((of) =>
      viewer(page, of).evaluate((el) => [el.dataset['pageReplies'], el.dataset['pageFailed']]),
    ),
  );

/**
 * Types `| fields n`, and waits until its output is whole: its first page has
 * loaded, and the engine's answer when that page is asked for again is dropped.
 */
async function plainLinesDropped(page: Page): Promise<void> {
  await workerReads(page, 'slow');
  await typeQuery(page, '| fields n');
  await expect(lineOne(page)).toHaveText('{"n":1}');
  await expect(output(page)).not.toHaveAttribute('data-done');
  await dropReplies(page, JSON.stringify('{"n":1}'));
  await outputDone(page, LINES);
  await expect.poll(() => dropped(page)).toBeGreaterThan(0);
}

/** The loaded lines of `| fields n` are in view, every row of it, under the whole output's line count. */
async function showsPlainLines(page: Page): Promise<void> {
  await expect(heading(page)).toHaveText(`${LINES.toLocaleString('en')} lines`);
  await expect(output(page)).not.toHaveAttribute('data-unavailable');
  await expect(lineOne(page)).toHaveText('{"n":1}');
  await expect(output(page).locator('.viewer-row[data-line="30"] .viewer-text')).toHaveText(
    '{"n":30}',
  );
  await expect(output(page).locator('.viewer-row[data-pending]')).toHaveCount(0);
  await expect(output(page).locator('[data-unanswered]')).toHaveCount(0);
}

/** Crashes the engine three times, each once it's up, and waits for it to come back. */
async function crashThrice(page: Page): Promise<void> {
  for (let n = 1; n <= 3; n += 1) {
    // oxlint-disable eslint/no-await-in-loop -- one crash, then its restart, before the next
    await pressCrash(page, 'engine');
    await expect(page.locator('.status-bar [data-restarts]')).toHaveText(`Engine restarts: ${n}`);
    // oxlint-enable eslint/no-await-in-loop
  }
}

test('isoloop: a request for lines scrolled past that gets no answer says nothing once every line in view has loaded (isoloop/web#551)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('./?editor=main');
  await openMade(page, 'long', LINES);
  await outputDone(page, LINES);
  const to = (n: number) =>
    output(page)
      .locator('.viewer-port')
      .evaluate(
        (el, top) => {
          el.scrollTop = top;
        },
        (n - 1) * 20,
      );
  const row = (n: number) => output(page).locator(`.viewer-row[data-line="${n}"]`);
  const unanswered = output(page).locator('[data-unanswered]');
  // As when a bus crash loses the answer to the middle's lines.
  await dropReplies(page, '"from":30000,');
  await to(30_051);
  await expect(row(30_051)).toHaveAttribute('data-pending', '');
  await expect.poll(() => dropped(page)).toBeGreaterThan(0);
  await to(50_051);
  await expect(row(50_051).locator('.viewer-text')).toHaveText(/^\{"n":50051,/);
  // The first request fails 5 s after it was sent.
  await expect(output(page)).not.toHaveAttribute('data-page-failed', '0', { timeout: 15_000 });
  await afterStopPage(page);
  await expect(output(page).locator('.viewer-row[data-pending]')).toHaveCount(0);
  await expect(unanswered).toHaveCount(0);

  // Back at the missing lines it does say it, and it goes with them out of view.
  await to(30_051);
  await expect(unanswered).toHaveText('The engine isn’t answering; lines will show when it does.', {
    timeout: 15_000,
  });
  await to(50_051);
  await expect(unanswered).toHaveCount(0);
});

for (const [build, path] of [
  ['isoloop', './'],
  ['native + worker', './native-workers/'],
] as const) {
  test(`${build}: a plain query keeps its loaded lines when the engine crashes at its end and can't read the file again`, async ({
    page,
    browserName,
  }, info) => {
    test.skip(browserName === 'firefox', 'Firefox reads on in a file that changed');
    test.setTimeout(120_000);
    const file = info.outputPath('growing.ndjson');
    await openDisk(page, file, () => page.goto(path));
    await plainLinesDropped(page);
    await pressCrash(page, 'engine');
    await appendFile(file, line(LINES + 1));
    await stopped(page);
    await afterStopPage(page);
    await showsPlainLines(page);
    // The lost request has failed since, and nothing more is asked.
    await afterTimeout(page);
    await showsPlainLines(page);
    const before = await requests(page);
    await page.waitForTimeout(2_000);
    expect(await requests(page)).toEqual(before);
  });

  test(`${build}: a plain query keeps its loaded lines after the engine's fourth crash at its end`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await crashThrice(page);
    await plainLinesDropped(page);
    // The lost request fails with the engine in native + worker: its message
    // never shows beside the one that says to reload, not even for a frame.
    await editor(page).evaluate((el) => {
      new MutationObserver(() => {
        const down = el
          .querySelector('[role="alert"]')
          ?.textContent?.startsWith('The engine stopped');
        if (down && el.querySelector('[data-unanswered]')) el.dataset['saidBoth'] = '';
      }).observe(el, { subtree: true, childList: true });
    });
    await pressCrash(page, 'engine');
    await engineDown(page);
    await showsPlainLines(page);
    await afterTimeout(page);
    await showsPlainLines(page);
    await saysReload(page);
    await expect(editor(page)).not.toHaveAttribute('data-said-both');
  });

  test(`${build}: a whole count whose final line never came shows no lines when the restarted engine can't read the file`, async ({
    page,
    browserName,
  }, info) => {
    test.skip(browserName === 'firefox', 'Firefox reads on in a file that changed');
    test.setTimeout(120_000);
    const file = info.outputPath('growing.ndjson');
    await openDisk(page, file, () => page.goto(path));
    await finalCountDropped(page);
    await pressCrash(page, 'engine');
    await appendFile(file, line(LINES + 1));
    await stopped(page);
    await showsNoCount(page);
    // The final line's own request fails 5 s after it was sent: the engine
    // has answered since, so the page doesn't say that it isn't answering.
    await page.waitForTimeout(6_000);
    await showsNoCount(page);
    await expect(output(page).locator('[data-unanswered]')).toHaveCount(0);

    // Opened again, it's counted again.
    const input = page.getByRole('region', { name: 'Files' }).locator('input[type=file]');
    await input.setInputFiles(file);
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText(`{"count":${LINES + 1}}`);
    await expect(heading(page)).toHaveText('1 lines');
  });

  test(`${build}: a whole count whose final line never came shows no lines after the engine's fourth crash`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await crashThrice(page);
    await finalCountDropped(page);
    await pressCrash(page, 'engine');
    await engineDown(page);
    await showsNoCount(page);
    await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'engine_down');
    await saysReload(page);
    // The final line's own request was still waiting.
    await afterTimeout(page);
    await showsNoCount(page);
    await saysReload(page);
    if (build === 'isoloop') {
      // An editor that restarts has no line of it either.
      await killEditor(page);
      await showsNoCount(page);
      await saysReload(page);
    }
  });

  test(`${build}: a count the engine's fourth crash stops partway shows no lines, whatever comes after`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await crashThrice(page);
    await workerReads(page, 'slow');
    await typeQuery(page, '| count');
    await partialCount(page);
    await pressCrash(page, 'engine');
    await engineDown(page);
    const noCount = async () => {
      await showsNoCount(page);
      await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'engine_down');
      // The status bar says why.
      await saysReload(page);
    };
    await noCount();

    // Nothing brings the engine back but a reload.
    await typeQuery(page, '| count by n');
    await openMade(page, 'long', 1_000);
    await afterStopPage(page);
    await noCount();
    if (build === 'isoloop') {
      // An editor that restarts later reads the page's record.
      await killEditor(page);
      await noCount();
    }
  });

  test(`${build}: once the engine is down the editor says to reload, and the viewers ask it for nothing more`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await crashThrice(page);
    // A plan's id, so a query typed later would show.
    const plan = await typeQuery(page, '| fields n, msg');
    await expect(output(page)).toHaveAttribute('data-plan', plan);
    await outputDone(page, LINES);
    const file = (await output(page).getAttribute('data-file')) ?? '';
    await expect(lineOne(page)).toHaveText(/^\{"n":1,/);
    await pressCrash(page, 'engine');
    await engineDown(page);
    await saysReload(page);
    const before = await requests(page);
    await toEnds(page);
    const blank = async () => {
      for (const of of VIEWERS) {
        // oxlint-disable eslint/no-await-in-loop -- one viewer, then the other
        const last = viewer(page, of).locator(`.viewer-row[data-line="${LINES}"]`);
        await expect(last).toHaveAttribute('data-pending', '');
        await expect(viewer(page, of).locator('[data-lines]')).toHaveText(
          `${LINES.toLocaleString('en')} lines`,
        );
        // oxlint-enable eslint/no-await-in-loop
      }
    };
    await blank();
    await afterTimeout(page);
    await blank();
    await saysReload(page);

    // Another query and another file change nothing: the page's record names the ones from before.
    await typeQuery(page, '| count by n');
    const other = await openMade(page, 'short', 1_000);
    expect(other.id).not.toBe(file);
    await afterStopPage(page);
    await expect(output(page)).toHaveAttribute('data-plan', plan);
    for (const of of VIEWERS)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one viewer, then the other
      await expect(viewer(page, of)).toHaveAttribute('data-file', file);
    await blank();
    await saysReload(page);
    expect(await requests(page)).toEqual(before);
    if (build !== 'isoloop') return;

    // An editor that restarts now has no lines, and asks for none.
    await killEditor(page);
    await saysReload(page);
    await afterTimeout(page);
    await saysReload(page);
    expect(await requests(page)).toEqual([
      ['0', '0'],
      ['0', '0'],
    ]);
  });

  test(`${build}: a page request that fails while the engine restarts says that lines will show, and they do`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    // The third restart in a row waits a second: time to scroll with no engine.
    for (let n = 1; n <= 2; n += 1) {
      // oxlint-disable eslint/no-await-in-loop -- one crash, then its restart, before the next
      await pressCrash(page, 'engine');
      await expect(page.locator('.status-bar [data-restarts]')).toHaveText(`Engine restarts: ${n}`);
      // oxlint-enable eslint/no-await-in-loop
    }
    await outputDone(page, LINES);
    // The message goes as soon as the engine answers, so the page notes it.
    await Promise.all(
      VIEWERS.map((of) =>
        viewer(page, of).evaluate((el) => {
          new MutationObserver(() => {
            const said = el.querySelector('[data-unanswered]')?.textContent;
            if (said) el.dataset['said'] = said;
          }).observe(el, { subtree: true, childList: true });
        }),
      ),
    );
    await pressCrash(page, 'engine');
    await page.waitForTimeout(200);
    await toEnds(page);
    for (const of of VIEWERS) {
      // oxlint-disable eslint/no-await-in-loop -- one viewer, then the other
      // On the bus a request fails only after 5 s.
      await expect(viewer(page, of)).toHaveAttribute(
        'data-said',
        'The engine isn’t answering; lines will show when it does.',
        { timeout: 15_000 },
      );
      await expect(
        viewer(page, of).locator(`.viewer-row[data-line="${LINES}"] .viewer-text`),
      ).toHaveText(new RegExp(`^\\{"n":${LINES},`), { timeout: 15_000 });
      await expect(viewer(page, of).locator('[data-unanswered]')).toHaveCount(0);
      // oxlint-enable eslint/no-await-in-loop
    }
    await expect(editor(page).getByRole('alert')).toHaveCount(0);
  });

  test(`${build}: a whole count and a plain query’s lines stay after the engine's fourth crash`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    for (const [query, first, whole] of [
      ['| count', `{"count":${LINES}}`, true],
      ['| fields n', '{"n":1}', false],
    ] as const) {
      // oxlint-disable eslint/no-await-in-loop -- one after the other, on one page
      await page.goto(path);
      await openMade(page, 'long', LINES);
      await outputDone(page, LINES);
      await crashThrice(page);
      if (!whole) await workerReads(page, 'slow');
      const plan = await typeQuery(page, query);
      await expect(output(page)).toHaveAttribute('data-plan', plan);
      if (whole) await outputDone(page, 1);
      await expect(lineOne(page)).toHaveText(first);
      if (!whole) await expect(output(page)).not.toHaveAttribute('data-done');
      await pressCrash(page, 'engine');
      await engineDown(page);
      await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'engine_down');
      await afterStopPage(page);
      await expect(lineOne(page)).toHaveText(first);
      await expect(heading(page)).toHaveText(whole ? '1 lines' : /^[1-9][\d,]* lines$/);
      await expect(output(page)).not.toHaveAttribute('data-unavailable');
      // oxlint-enable eslint/no-await-in-loop
    }
  });
}
