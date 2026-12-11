// The TypeScript engine in its isolate (M9 A3): a file opened on the bus is
// parsed, paged through `results.page`, and resumed from `parse.checkpoint`
// after the engine crashes, once or twice in a row, with the checkpoint never
// going back (decisions 27 and 45), and stopped with a message when another
// tab holds the file it writes. The page has no file or crash controls yet
// (A6, A7), so the specs use the kernel the E2E build exposes.
import type { Page } from '@playwright/test';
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
  // No error reported twice, none missed.
  expect(run.errors).toEqual(
    Array.from({ length: LINES / BAD_EVERY }, (_, i) => (i + 1) * BAD_EVERY),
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
      topics: Record<string, unknown>;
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
      { groupBy: ['service'], aggregate: { count: { fn: 'count' } } },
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

test('never reports its own output file as open elsewhere after a crash mid-write', async ({
  page,
}) => {
  // Each kill comes as a checkpoint arrives, while the engine goes on to its
  // next slice and writes its output through a sync access handle. The
  // restarted engine opens that file again at once; if the killed worker
  // still held it, the open would fail as another tab's hold does
  // (isoloop/web#424, item 5), and the parse would stop as `open_elsewhere`.
  // Three kills, the most the kernel restarts in a minute.
  await openAndParse(page, [2, 4, 6]);
  // A stopped parse fails here at once, naming its code, not on a timeout.
  await expect
    .poll(
      async () => {
        const run = await runOf(page);
        const blocked = run.progress.find((p) => p.blocked !== undefined)?.blocked;
        if (blocked) return blocked;
        return run.checkpoints.at(-1) === run.size ? 'parsed' : 'parsing';
      },
      { timeout: 60_000 },
    )
    .toBe('parsed');
  const run = await expectParsed(page);
  expect(run.crashes).toBe(3);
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

async function openEditor(page: Page) {
  await page.goto('./');
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  return page.locator('[data-surface="editor"] [data-part="editor"]');
}

test('tells the editor when another tab holds the file the engine writes', async ({ page }) => {
  const editor = await openEditor(page);
  const id = await newId(page);
  const other = await holdOutputInAnotherTab(page, id);
  await openText(page, id, '{"a":1}\n{"a":2}\n');
  await expect(editor.locator('output')).toHaveAttribute('data-blocked', 'open_elsewhere');
  await expect(editor.getByRole('alert')).toContainText('open in another tab');
  await other.close();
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
