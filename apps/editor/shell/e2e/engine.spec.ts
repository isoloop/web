// The TypeScript engine in its isolate (M9 A3): a dropped file is parsed and
// paged, and resumed from its checkpoint after the engine crashes, and
// stopped with a message when another tab holds the file it writes, in its
// isolate and on the main thread, where its output goes through the writer
// worker (decision 80). Files are dropped on the page and crashes come from
// the page's Crash control. The specs check what the page shows: the share
// parsed, the summary's counts, the error list's lines and "Engine restarts"
// (decision 99). The checkpoint's order, no error reported twice, and two
// crashes in a row have no control on the page and are in the engine's unit
// tests (engine/src/remote/start.test.ts).
import type { Page } from '@playwright/test';
import { ERRORS_PER_FILE } from 'editor-contracts';
import { LOCAL_BASES } from '../src/remotes.ts';
import { dropFile, dropText, nextIdShim, setNextId } from './drop.ts';
import { expect, test } from './fixtures.ts';
import {
  crashOnHeld,
  crashOnPending,
  HELD_CHANNEL,
  HELD_KILLS,
  HELD_SHIM,
  heldOf,
  PENDING_CHANNEL,
  pendingOf,
  pendingShim,
} from './held.ts';
import { errorList, output, outputDone, summary, typeQuery } from './output-file.ts';

/** Lines in the generated file; every 1,000th isn't JSON. */
const LINES = 120_000;
const BAD_EVERY = 1_000;

const status = (page: Page) => page.getByRole('status').locator('[data-engine]');
const editorOf = (page: Page) => page.locator('[data-surface="editor"] [data-part="editor"]');
const control = (page: Page, name: 'block' | 'crash') =>
  page.getByRole('group', { name: 'Engine' }).locator(`button[name="${name}"]`);
const inputViewer = (page: Page) => page.locator('[data-viewer="input"]');
const parsedAgain = async (page: Page): Promise<number> =>
  Number(
    await page
      .getByRole('complementary', { name: 'Measurements' })
      .locator('[data-metric="parsed-again"]')
      .getAttribute('data-value'),
  );
/** The share the status bar says is parsed, from "N lines, P% parsed". */
const share = async (page: Page): Promise<number> => {
  const text = (await status(page).textContent()) ?? '';
  const match = /, (\d+)% parsed$/.exec(text);
  return match ? Number(match[1]) : -1;
};

/**
 * Opens the editor, makes an NDJSON file of `lines` lines in the page, about
 * 200 bytes each, and drops it on the page.
 */
async function openAndParse(page: Page, lines = LINES): Promise<void> {
  await page.goto('./');
  await expect(status(page)).toHaveAttribute('data-engine', 'ready');
  const file = await page.evaluateHandle(
    ({ count, badEvery }) => {
      const parts: string[] = [];
      for (let from = 1; from <= count; from += 10_000) {
        const chunk: string[] = [];
        for (let i = from; i < from + 10_000 && i <= count; i += 1)
          chunk.push(
            i % badEvery === 0
              ? `not json ${i}`
              : JSON.stringify({
                  ts: 1_700_000_000_000 + i,
                  level: ['info', 'warn', 'error'][i % 3],
                  service: ['api', 'auth', 'billing', 'search'][i % 4],
                  i,
                  msg: `request ${i} handled in ${i % 97} ms, ${'x'.repeat(100)}`,
                }),
          );
        parts.push(`${chunk.join('\n')}\n`);
      }
      return new File(parts, 'generated.ndjson');
    },
    { count: lines, badEvery: BAD_EVERY },
  );
  await dropFile(page, file);
}

/** Waits for the whole file to be parsed, then checks what the page shows for it. */
async function expectParsed(page: Page, lines = LINES): Promise<void> {
  await expect(status(page)).toHaveText(`${lines.toLocaleString('en')} lines, 100% parsed`, {
    timeout: 120_000,
  });
  const errors = lines / BAD_EVERY;
  await expect(summary(page)).toHaveAttribute('data-records', String(lines - errors), {
    timeout: 15_000,
  });
  await expect(summary(page)).toHaveAttribute('data-errors', String(errors));
  // The file's first ERRORS_PER_FILE errors, one entry each, through any crash.
  await expect
    .poll(() =>
      errorList(page)
        .locator('li')
        .evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-error-line')))),
    )
    .toEqual(
      Array.from({ length: Math.min(ERRORS_PER_FILE, errors) }, (_, i) => (i + 1) * BAD_EVERY),
    );
  await expect(inputViewer(page)).toHaveAttribute('data-total', String(lines));
}

test('parses a dropped file and pages it and its output', async ({ page }) => {
  test.setTimeout(120_000);
  await openAndParse(page);
  await expectParsed(page);
  expect(await parsedAgain(page)).toBe(0);
  await expect(page.getByRole('status').locator('[data-restarts]')).toHaveCount(0);
  await expect(inputViewer(page).locator('.viewer-row[data-line="1"] .viewer-text')).toContainText(
    '"i":1,',
  );
  // With no query the output is every record as it is, written to OPFS in a worker.
  await outputDone(page, LINES - LINES / BAD_EVERY);
  await expect(output(page).locator('.viewer-row[data-line="1"] .viewer-text')).toContainText(
    '"i":1,',
  );
  await typeQuery(page, '| count by service');
  await outputDone(page, 4);
  // 30,000 lines per service, in the order each first appears; the lines that
  // aren't JSON are every 1,000th, all `api`'s (i % 4 === 0).
  const rows = [1, 2, 3, 4].map((line) =>
    output(page).locator(`.viewer-row[data-line="${line}"] .viewer-text`),
  );
  await expect(rows[0]!).toHaveText('{"service":"auth","count":30000}');
  await expect(rows[1]!).toHaveText('{"service":"billing","count":30000}');
  await expect(rows[2]!).toHaveText('{"service":"search","count":30000}');
  await expect(rows[3]!).toHaveText('{"service":"api","count":29880}');
});

test('resumes from the checkpoint after the engine crashes mid-parse', async ({ page }) => {
  test.setTimeout(240_000);
  // About 100 MB, so the parse is still going when the crash lands.
  const lines = 500_000;
  await openAndParse(page, lines);
  // Pressed once the parse is well under way and far from its end: past the
  // first checkpoints, and with most of the file still to read.
  let at = -1;
  await expect
    .poll(
      async () => {
        at = await share(page);
        return at >= 5;
      },
      { intervals: [20], timeout: 60_000 },
    )
    .toBe(true);
  expect(at, 'the parse was too far on to crash it mid-parse').toBeLessThanOrEqual(60);
  await control(page, 'crash').click();
  await expect(page.getByRole('status').locator('[data-restarts]')).toHaveText(
    'Engine restarts: 1',
    { timeout: 30_000 },
  );
  await expectParsed(page, lines);
  // The restarted engine read the file again below the checkpoint it resumed
  // from: the crash came before the parse's end.
  expect(await parsedAgain(page)).toBeGreaterThan(0);
});

// A crash during a block, with an open of the output file in flight, can
// leave Chromium holding that file for a while after the engine restarts:
// the restarted engine's first open waits for it (isoloop/web#462).
test('resumes from the checkpoint after the engine crashes while blocked mid-parse', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const lines = 500_000;
  await openAndParse(page, lines);
  await expect.poll(() => share(page), { intervals: [20] }).toBeGreaterThanOrEqual(1);
  expect(await share(page)).toBeLessThan(100);
  await control(page, 'block').click();
  await page.waitForTimeout(300);
  expect(await share(page), 'the parse ended before the block').toBeLessThan(100);
  await control(page, 'crash').click();
  await expect(page.getByRole('status').locator('[data-restarts]')).toHaveText(
    'Engine restarts: 1',
    { timeout: 30_000 },
  );
  await expectParsed(page, lines);
  expect(await parsedAgain(page)).toBeGreaterThan(0);
});

// The same fault as above on every run, not only when the block happens to
// land on an open: the shim keeps the engine's thread busy from the task that
// starts the open, so the kill always finds it in flight (isoloop/web#481).
test('resumes after a crash with an open of its output file in flight', async ({ page }) => {
  test.setTimeout(120_000);
  await page.context().route(`${LOCAL_BASES.engine}remoteEntry.js`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: pendingShim('loop') + (await response.text()) });
  });
  await page.addInitScript(crashOnPending, { channel: PENDING_CHANNEL, busy: 'loop' as const });
  await openAndParse(page);
  // Fails as soon as the editor shows a code, naming it, rather than on a timeout.
  const out = editorOf(page).locator('output');
  const outcome = async () => {
    const blocked = await out.getAttribute('data-blocked');
    if (blocked) return blocked;
    return (await share(page)) === 100 ? 'parsed' : 'parsing';
  };
  await expect.poll(outcome, { timeout: 60_000 }).not.toBe('parsing');
  expect(await outcome()).toBe('parsed');
  await expectParsed(page);
  await expect(page.getByRole('status').locator('[data-restarts]')).toHaveText(
    'Engine restarts: 1',
  );
  // It resumed from its checkpoint, not from the file's start.
  expect(await parsedAgain(page)).toBeGreaterThan(0);
  // One kill, before the open settled. The restarted engine's third call was
  // let through: in Chromium that's a retry of its first open, refused until
  // the browser lets go of the file.
  expect(await pendingOf(page)).toEqual({ asked: 2, killed: 1, settled: 0 });
});

test('never reports its own output file as open elsewhere after a crash mid-write', async ({
  page,
}) => {
  test.setTimeout(120_000);
  // The engine is killed while it holds a sync access handle on its output
  // file, three times. The restarted engine opens that file again at once;
  // if the killed worker still held it, the open would fail as another
  // tab's hold does (isoloop/web#424, item 5), and the parse would stop as
  // `open_elsewhere`. The shim holds the handle; the page's Crash control kills.
  await page.context().route(`${LOCAL_BASES.engine}remoteEntry.js`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: HELD_SHIM + (await response.text()) });
  });
  await page.addInitScript(crashOnHeld, { channel: HELD_CHANNEL, kills: HELD_KILLS });
  await openAndParse(page);
  // Fails as soon as the editor shows a code, naming it, rather than on a timeout.
  const out = editorOf(page).locator('output');
  const outcome = async () => {
    const blocked = await out.getAttribute('data-blocked');
    if (blocked) return blocked;
    return (await share(page)) === 100 ? 'parsed' : 'parsing';
  };
  await expect.poll(outcome, { timeout: 60_000 }).not.toBe('parsing');
  expect(await outcome()).toBe('parsed');
  await expectParsed(page);
  // Each kill restarted the engine, and the last engine went on past a held handle.
  await expect(page.getByRole('status').locator('[data-restarts]')).toHaveText(
    `Engine restarts: ${HELD_KILLS}`,
  );
  const held = await heldOf(page);
  expect(held.killed).toBe(HELD_KILLS);
  expect(held.asked).toBeGreaterThan(HELD_KILLS);
});

/** A file id in UUID form, unique to this run. */
const freshId = (): string => crypto.randomUUID();

/**
 * Opens a second tab of the same origin that holds a writer on the output
 * file of `id`; its lock refuses the engine's sync access handle on it.
 */
async function holdOutputInAnotherTab(page: Page, id: string): Promise<Page> {
  const other = await page.context().newPage();
  await other.goto('./');
  await other.evaluate(
    async (name) => {
      const root = await navigator.storage.getDirectory();
      const dir = await (
        await root.getDirectoryHandle('editor', { create: true })
      ).getDirectoryHandle('output', { create: true });
      const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
      Reflect.set(globalThis, 'heldWriter', writer);
    },
    `${encodeURIComponent(id)}.ndjson`,
  );
  return other;
}

/** Opens the editor, with the engine where `engine` says, and waits for it. */
async function openEditor(page: Page, engine: 'isolate' | 'main' = 'isolate') {
  // The next file's id, known before the page opens it.
  await page.addInitScript(nextIdShim);
  await page.goto(`./?engine=${engine}`);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  return page.locator('[data-surface="editor"] [data-part="editor"]');
}

// On the main thread the engine writes through its writer worker (decision
// 80), which gets the same refusal and passes it back.
for (const engine of ['isolate', 'main'] as const) {
  test(`engine=${engine}: tells the editor when another tab holds the file the engine writes`, async ({
    page,
  }) => {
    const editor = await openEditor(page, engine);
    const id = freshId();
    const other = await holdOutputInAnotherTab(page, id);
    await setNextId(page, id);
    expect(await dropText(page, '{"a":1}\n{"a":2}\n')).toBe(id);
    // The engine's first open of the file waits about 5 s for a hold to end
    // before it says so: a crashed engine's worker may still hold it.
    await expect(editor.locator('output')).toHaveAttribute('data-blocked', 'open_elsewhere', {
      timeout: 15_000,
    });
    await expect(editor.getByRole('alert')).toContainText('open in another tab');
    await other.close();
  });
}

test('engine=main: opening a file again after the writer worker failed to load the engine starts over', async ({
  page,
}) => {
  // The engine's entry is fetched first by the page, then by the writer
  // worker: the worker's fetch fails once, so its first writer can't load
  // the engine remote.
  let hits = 0;
  await page.context().route(/localhost:4801\/remoteEntry\.js/, async (route) => {
    hits += 1;
    if (hits === 2) await route.abort();
    else await route.continue();
  });
  const editor = await openEditor(page, 'main');
  const out = editor.locator('output');
  await dropText(page, '{"a":1}\n');
  // When the failure comes before this open, the open already starts a new
  // worker and parses; when it comes after, the parse stops with `failed`.
  await expect
    .poll(async () => (await out.getAttribute('data-blocked')) ?? (await out.textContent()))
    .toMatch(/^(failed|ready, 1 lines parsed)$/);
  // Either way the next open parses, through a writer that loaded the engine.
  await dropText(page, '{"b":1}\n{"b":2}\n');
  await expect(out).toHaveText('ready, 2 lines parsed');
  await expect(out).not.toHaveAttribute('data-blocked');
  expect(hits).toBeGreaterThanOrEqual(3);
});

test('engine=main: writes the output to OPFS through the writer worker, and pages it from there', async ({
  page,
}) => {
  const editor = await openEditor(page, 'main');
  const text = '{"a":1}\n{"a":2}\n{"a":3}\n';
  const id = await dropText(page, text);
  await expect(editor.locator('output')).toHaveText('ready, 3 lines parsed');
  // The output file is in OPFS, as the engine's isolate writes it: the main
  // thread has no sync access handle, so without the worker it'd be in memory.
  const stored = await page.evaluate(
    async (name) => {
      const root = await navigator.storage.getDirectory();
      const dir = await (await root.getDirectoryHandle('editor')).getDirectoryHandle('output');
      return (await (await dir.getFileHandle(name)).getFile()).text();
    },
    `${encodeURIComponent(id)}.ndjson`,
  );
  expect(stored).toBe(text);
  // The editor's isolate asks for pages, which the main-thread engine answers
  // through the host's responder (decisions 70 and 71).
  await expect(
    editor.locator('[data-viewer="output"] .viewer-row[data-line="3"] .viewer-text'),
  ).toHaveText('{"a":3}');
  await expect(
    editor.locator('[data-viewer="input"] .viewer-row[data-line="2"] .viewer-text'),
  ).toHaveText('{"a":2}');
});

test('opens the next file while another tab holds the last one’s output', async ({ page }) => {
  const editor = await openEditor(page);
  // Opened from the page, so this tab holds the file's id and the second
  // tab's sweep of closed tabs' output leaves it alone (decision 77).
  await page
    .getByRole('region', { name: 'Files' })
    .locator('input[type=file]')
    .setInputFiles({
      name: 'first.ndjson',
      mimeType: 'application/x-ndjson',
      buffer: Buffer.from('{"a":1}\n{"a":2}\n'),
    });
  await expect(editor.locator('output')).toHaveText('ready, 2 lines parsed');
  const first = await page.locator('[data-current]').getAttribute('data-current');
  if (!first) throw new Error('no file open');
  const other = await holdOutputInAnotherTab(page, first);
  await dropText(page, '{"b":1}\n{"b":2}\n{"b":3}\n');
  await expect(editor.locator('output')).toHaveText('ready, 3 lines parsed');
  await expect(editor.locator('output')).not.toHaveAttribute('data-blocked');
  await other.close();
});
