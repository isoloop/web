// The TypeScript engine in its isolate (M9 A3): a file opened on the bus is
// parsed, paged through `results.page`, and resumed from `parse.checkpoint`
// after the engine crashes, once or twice in a row, with the checkpoint never
// going back (decisions 27 and 45), and stopped with a message when another
// tab holds the file it writes, in its isolate and on the main thread, where
// its output goes through the writer worker (decision 80). The page has no file or crash controls yet
// (A6, A7), so the specs use the kernel the E2E build exposes.
import type { Page } from '@playwright/test';
import { ERRORS_PER_FILE } from 'editor-contracts';
import { LOCAL_BASES } from '../src/remotes.ts';
import { expect, test } from './fixtures.ts';

/** Lines in the generated file; every 1,000th isn't JSON. */
const LINES = 120_000;
const BAD_EVERY = 1_000;

type Run = {
  size: number;
  checkpoints: number[];
  progress: { bytes: number; lines: number; reparsedBytes: number; blocked?: string }[];
  stats?: { records: number; errors: number; blank: number };
  errors: number[];
  crashes: number;
};

/**
 * Opens the editor, makes an NDJSON file of about 20 MB in the page, publishes
 * it on `file.opened`, and records the engine's checkpoints, progress and
 * errors. `crashAt` lists the checkpoints (by count, from 1) after which the
 * engine's worker is killed, as a crash; `crashOnError` the error, by count.
 */
async function openAndParse(page: Page, crashAt: number[], crashOnError?: number): Promise<void> {
  await page.goto('./');
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  await page.evaluate(
    ({ lines, badEvery, crashAfter, killOnError }) => {
      type Kernel = {
        publish(topic: unknown, value: unknown, opts?: { key?: string }): Promise<void>;
        subscribe(
          topic: unknown,
          fn: (r: { value: never }) => void,
          opts?: { from?: string },
        ): () => void;
        inspect(): { kill(id: string): Promise<void> };
      };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
      const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
        kernel: Kernel;
        topics: Record<string, unknown> & { newFileId: () => string };
      };
      const parts: string[] = [];
      for (let i = 1; i <= lines; i += 1)
        parts.push(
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
      const file = new File([`${parts.join('\n')}\n`], 'generated.ndjson');
      const run: Run = { size: file.size, checkpoints: [], progress: [], errors: [], crashes: 0 };
      Reflect.set(globalThis, 'run', run);
      kernel.subscribe(
        topics['parseCheckpoint'],
        (r: { value: { offset: number } }) => {
          run.checkpoints.push(r.value.offset);
          if (crashAfter.includes(run.checkpoints.length) && r.value.offset < file.size) {
            run.crashes += 1;
            void kernel.inspect().kill('engine');
          }
        },
        { from: 'earliest' },
      );
      kernel.subscribe(topics['parseProgress'], (r: { value: Run['progress'][number] }) =>
        run.progress.push(r.value),
      );
      kernel.subscribe(topics['parseStats'], (r: { value: NonNullable<Run['stats']> }) => {
        run.stats = r.value;
      });
      kernel.subscribe(
        topics['parseErrors'],
        (r: { value: { line: number } }) => {
          run.errors.push(r.value.line);
          if (run.errors.length === killOnError) {
            run.crashes += 1;
            void kernel.inspect().kill('engine');
          }
        },
        { from: 'earliest' },
      );
      void kernel.publish(topics['fileOpened'], {
        id: topics.newFileId(),
        name: file.name,
        size: file.size,
        file,
      });
    },
    { lines: LINES, badEvery: BAD_EVERY, crashAfter: crashAt, killOnError: crashOnError },
  );
}

const runOf = (page: Page): Promise<Run> =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by openAndParse
  page.evaluate(() => Reflect.get(globalThis, 'run') as Run);

/** Waits for the checkpoint at the file's end, then checks what every parse must give. */
async function expectParsed(page: Page): Promise<Run> {
  await expect
    .poll(
      async () => {
        const run = await runOf(page);
        return run.checkpoints.at(-1) === run.size;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  // The last stats follow the last checkpoint in the same step.
  await expect.poll(async () => (await runOf(page)).stats?.records).toBe(LINES - LINES / BAD_EVERY);
  const run = await runOf(page);
  expect(run.stats).toMatchObject({ errors: LINES / BAD_EVERY, blank: 0 });
  // The file's first ERRORS_PER_FILE errors (of 120) go out: no error
  // reported twice, none missed, none past them, through any crash.
  expect(run.errors).toEqual(
    Array.from({ length: ERRORS_PER_FILE }, (_, i) => (i + 1) * BAD_EVERY),
  );
  // The checkpoint never goes back (decision 45).
  expect(run.checkpoints).toEqual(run.checkpoints.toSorted((a, b) => a - b));
  return run;
}

test('parses an opened file and answers page requests from it and its output', async ({ page }) => {
  await openAndParse(page, []);
  const run = await expectParsed(page);
  expect(run.progress.at(-1)).toMatchObject({ bytes: run.size, lines: LINES, reparsedBytes: 0 });

  const pages = await page.evaluate(async () => {
    type Kernel = {
      request(topic: unknown, value: unknown): Promise<{ lines: string[]; total: number }>;
      publish(topic: unknown, value: unknown, opts?: { key?: string }): Promise<void>;
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: Kernel;
      topics: Record<string, unknown> & { newPlanId: () => string };
    };
    const input = await kernel.request(topics['resultsPage'], { of: 'input', from: 999, count: 2 });
    // With no plan the output is every record as it is, written to OPFS in a worker.
    const records = await kernel.request(topics['resultsPage'], {
      of: 'output',
      from: 998,
      count: 2,
    });
    await kernel.publish(
      topics['query'],
      { groupBy: ['service'], aggregate: { count: { fn: 'count' } }, planId: topics.newPlanId() },
      { key: String(topics['CURRENT']) },
    );
    for (;;) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- until the new plan's output is built
      const output = await kernel.request(topics['resultsPage'], {
        of: 'output',
        from: 0,
        count: 10,
      });
      if (output.total === 4 && output.lines.join().includes('"count":29880'))
        return { input, records, output };
      // oxlint-disable-next-line eslint/no-await-in-loop -- a short wait between asks
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });
  expect(pages.input.lines).toEqual(['not json 1000', expect.stringContaining('"i":1001,')]);
  expect(pages.input.total).toBe(LINES);
  expect(pages.records.lines).toEqual([
    expect.stringContaining('"i":999,'),
    expect.stringContaining('"i":1001,'),
  ]);
  expect(pages.records.total).toBe(LINES - LINES / BAD_EVERY);
  // 30,000 lines per service, in the order each first appears; the lines that
  // aren't JSON are every 1,000th, all `api`'s (i % 4 === 0).
  expect(pages.output.lines).toEqual([
    '{"service":"auth","count":30000}',
    '{"service":"billing","count":30000}',
    '{"service":"search","count":30000}',
    '{"service":"api","count":29880}',
  ]);
});

test('resumes from the checkpoint after the engine crashes mid-parse', async ({ page }) => {
  await openAndParse(page, [2]);
  const run = await expectParsed(page);
  expect(run.crashes).toBe(1);
  // The restarted engine read the file again below the checkpoint it resumed from.
  expect(run.progress.at(-1)?.reparsedBytes).toBeGreaterThan(0);
});

test('never moves the checkpoint back after two crashes in a row', async ({ page }) => {
  // The second crash comes on the first checkpoint the restarted engine publishes.
  await openAndParse(page, [2, 3]);
  const run = await expectParsed(page);
  expect(run.crashes).toBe(2);
  expect(run.progress.at(-1)?.reparsedBytes).toBeGreaterThan(0);
});

/** The BroadcastChannel the held-handle shim and the page talk on. */
const HELD_CHANNEL = 'editor-e2e-held-output';
/** Kills while the engine holds its output handle: the most the kernel restarts in a minute. */
const HELD_KILLS = 3;

/**
 * Prepended to the engine remote's entry, test only, which the engine's
 * worker loads before its code. On every third sync
 * access handle the engine opens on an output file (`<id>.ndjson`), it takes
 * the handle, says so on HELD_CHANNEL, and waits for the page's answer
 * before giving it to the engine: `kill` never comes back, so the worker
 * dies holding the handle; `go` lets the engine carry on. So each kill lands
 * while the browser's handle is open, whatever the browser's timing.
 */
const HELD_SHIM = `(() => {
  const proto = globalThis.FileSystemFileHandle && globalThis.FileSystemFileHandle.prototype;
  if (!proto || !proto.createSyncAccessHandle || globalThis.heldShim) return;
  globalThis.heldShim = true;
  const create = proto && proto.createSyncAccessHandle;
  if (!create) return;
  const channel = new BroadcastChannel(${JSON.stringify(HELD_CHANNEL)});
  let opens = 0;
  proto.createSyncAccessHandle = async function (...args) {
    const handle = await create.apply(this, args);
    if (!/^[^.]+\\.ndjson$/.test(this.name) || (opens += 1) % 3 !== 0) return handle;
    const answer = await new Promise((resolve) => {
      channel.onmessage = (e) => resolve(e.data);
      channel.postMessage('held');
    });
    if (answer === 'kill') await new Promise(() => {});
    return handle;
  };
})();
`;

test('never reports its own output file as open elsewhere after a crash mid-write', async ({
  page,
}) => {
  // The engine is killed while it holds a sync access handle on its output
  // file, three times. The restarted engine opens that file again at once;
  // if the killed worker still held it, the open would fail as another
  // tab's hold does (isoloop/web#424, item 5), and the parse would stop as
  // `open_elsewhere`. The shim holds the handle; the page kills.
  await page.context().route(`${LOCAL_BASES.engine}remoteEntry.js`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: HELD_SHIM + (await response.text()) });
  });
  await page.addInitScript(
    ({ channel, kills }) => {
      type Kernel = {
        inspect(): { kill(id: string): Promise<void> };
        on(event: 'isolate:ready', fn: (e: { id: string }) => void): () => void;
      };
      const held = { asked: 0, killed: 0, restarted: 0 };
      Reflect.set(globalThis, 'held', held);
      const talk = new BroadcastChannel(channel);
      talk.addEventListener('message', (e: MessageEvent) => {
        if (e.data !== 'held') return;
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
        const { kernel } = Reflect.get(globalThis, 'editorE2E') as { kernel: Kernel };
        held.asked += 1;
        if (held.killed >= kills) {
          talk.postMessage('go');
          return;
        }
        if (held.killed === 0)
          kernel.on('isolate:ready', (ready) => {
            if (ready.id === 'engine') held.restarted += 1;
          });
        held.killed += 1;
        void kernel.inspect().kill('engine');
      });
    },
    { channel: HELD_CHANNEL, kills: HELD_KILLS },
  );
  await openAndParse(page, []);
  // Fails as soon as a record carries a code, naming it, rather than on a timeout.
  const outcome = async () => {
    const run = await runOf(page);
    const blocked = run.progress.find((p) => p.blocked !== undefined)?.blocked;
    if (blocked) return blocked;
    return run.checkpoints.at(-1) === run.size ? 'parsed' : 'parsing';
  };
  await expect.poll(outcome, { timeout: 60_000 }).not.toBe('parsing');
  expect(await outcome()).toBe('parsed');
  await expectParsed(page);
  const heldOf = () =>
    page.evaluate(
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the init script above
      () => Reflect.get(globalThis, 'held') as { asked: number; killed: number; restarted: number },
    );
  // Each kill restarted the engine, and the last engine went on past a held handle.
  await expect.poll(async () => (await heldOf()).restarted).toBe(HELD_KILLS);
  const held = await heldOf();
  expect(held.killed).toBe(HELD_KILLS);
  expect(held.asked).toBeGreaterThan(HELD_KILLS);
});

test('reports no error twice when the engine crashes just after reporting one', async ({
  page,
}) => {
  await openAndParse(page, [], 30);
  const run = await expectParsed(page);
  expect(run.crashes).toBe(1);
});

/** A fresh file id, from the page's `newFileId`. */
const newId = (page: Page): Promise<string> =>
  page.evaluate(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { topics } = Reflect.get(globalThis, 'editorE2E') as {
      topics: { newFileId: () => string };
    };
    return topics.newFileId();
  });

/** Publishes `text` on `file.opened` as the file `id`. */
const openText = (page: Page, id: string, text: string): Promise<void> =>
  page.evaluate(
    ([fileId, body]) => {
      type Kernel = { publish(topic: unknown, value: unknown): Promise<void> };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
      const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
        kernel: Kernel;
        topics: Record<string, unknown>;
      };
      const file = new File([body], `${fileId}.ndjson`);
      void kernel.publish(topics['fileOpened'], {
        id: fileId,
        name: file.name,
        size: file.size,
        file,
      });
    },
    [id, text] as const,
  );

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
    const id = await newId(page);
    const other = await holdOutputInAnotherTab(page, id);
    await openText(page, id, '{"a":1}\n{"a":2}\n');
    await expect(editor.locator('output')).toHaveAttribute('data-blocked', 'open_elsewhere');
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
  await openText(page, await newId(page), '{"a":1}\n');
  // When the failure comes before this open, the open already starts a new
  // worker and parses; when it comes after, the parse stops with `failed`.
  await expect
    .poll(async () => (await out.getAttribute('data-blocked')) ?? (await out.textContent()))
    .toMatch(/^(failed|ready, 1 lines parsed)$/);
  // Either way the next open parses, through a writer that loaded the engine.
  await openText(page, await newId(page), '{"b":1}\n{"b":2}\n');
  await expect(out).toHaveText('ready, 2 lines parsed');
  await expect(out).not.toHaveAttribute('data-blocked');
  expect(hits).toBeGreaterThanOrEqual(3);
});

test('engine=main: writes the output to OPFS through the writer worker, and pages it from there', async ({
  page,
}) => {
  const editor = await openEditor(page, 'main');
  const id = await newId(page);
  const text = '{"a":1}\n{"a":2}\n{"a":3}\n';
  await openText(page, id, text);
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
  await openText(page, await newId(page), '{"b":1}\n{"b":2}\n{"b":3}\n');
  await expect(editor.locator('output')).toHaveText('ready, 3 lines parsed');
  await expect(editor.locator('output')).not.toHaveAttribute('data-blocked');
  await other.close();
});
