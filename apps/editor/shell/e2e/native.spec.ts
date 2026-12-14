// The two native builds (M9 A7b, decisions 8 and 68): no kernel, no bus and
// no watchers. Plain native runs both remotes on the main thread, the
// engine's output through the writer worker (decision 80); native + worker
// runs the engine in a worker of the page's own, over `postMessage`. On each:
// a parse completes, its pages and errors show, the progress names the file
// and the plan, and only the file's first 100 errors are listed (decisions
// 85, 86, 88, 89 and 91), a file another build stored opens by its path,
// and output left by closed tabs is removed at start (decision 77). On plain
// native, the writer worker writes the output to OPFS and pages it from
// there, another tab's hold on that file gives decision 30's message, and a
// full quota gives `no_space` (decision 78). The specs use the page's own
// controls: these builds have no E2E hook.
import type { Page } from '@playwright/test';
import { LOCAL_BASES, originsOf } from '../src/remotes.ts';
import { expect, test } from './fixtures.ts';

type Native = 'native' | 'native-workers';
const BUILDS: Readonly<Record<Native, { name: string; engine: string }>> = {
  native: { name: 'Native', engine: 'main thread' },
  'native-workers': { name: 'Native + worker', engine: 'worker' },
};

/** The page's browser check probes module workers with a `data:` worker, which the CSP refuses (smoke.spec.ts). */
const probe = (m: { text: string }): boolean => m.text.includes('data:,') && /worker/i.test(m.text);

const editorOf = (page: Page) => page.locator('[data-surface="editor"] [data-part="editor"]');

/** Opens a native build and waits for its engine. */
async function openBuild(page: Page, build: Native) {
  await page.goto(`./${build}/`);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  return editorOf(page);
}

/** Opens `text` with the page's file input, as a user picking a file. */
async function pick(page: Page, name: string, text: string): Promise<void> {
  await page
    .getByRole('region', { name: 'Files' })
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'application/x-ndjson', buffer: Buffer.from(text) });
}

/** `lines` records, every `badEvery`th line not JSON. */
const made = (lines: number, badEvery: number): string =>
  Array.from({ length: lines }, (_, i) =>
    (i + 1) % badEvery === 0
      ? `not json ${i + 1}`
      : JSON.stringify({ n: i + 1, level: ['info', 'warn', 'error'][i % 3] }),
  ).join('\n') + '\n';

for (const build of ['native', 'native-workers'] as const) {
  const { name, engine } = BUILDS[build];

  test(`${name}: starts with no kernel, under the CSP, and says where each part runs`, async ({
    page,
    messages,
  }) => {
    const requested: string[] = [];
    page.on('request', (r) => requested.push(new URL(r.url()).pathname));
    const workerScript = page.waitForResponse((r) =>
      /\/assets\/(writer|engine)\.worker-[\w-]+\.js$/.test(new URL(r.url()).pathname),
    );
    const response = await page.goto(`./${build}/`);
    // The page and its worker each get the policy, with the remotes' origins.
    const policies = await Promise.all(
      [response, await workerScript].map(
        async (r) => (await r?.headerValue('content-security-policy')) ?? '',
      ),
    );
    for (const csp of policies)
      for (const directive of ['worker-src', 'script-src']) {
        const sources = csp.split('; ').find((d) => d.startsWith(`${directive} `)) ?? '';
        for (const origin of originsOf(LOCAL_BASES)) expect(sources).toContain(origin);
      }
    const status = page.getByRole('status');
    await expect(status.locator('[data-build]')).toHaveText(
      'Build: Isoloop Native Native + worker',
    );
    await expect(status.locator('[data-build] [aria-current="page"]')).toHaveText(name);
    await expect(status.locator('[data-mode="editor"]')).toHaveText('Editor: main thread');
    await expect(status.locator('[data-mode="engine"]')).toHaveText(`Engine: ${engine}`);
    await expect(status.locator('[data-engine]')).toHaveAttribute('data-engine', 'ready');
    await expect(editorOf(page)).toHaveAttribute('data-where', 'main');
    await expect(editorOf(page).locator('output')).toHaveAttribute('data-engine', 'ready');
    // Generating and keeping need the kernel, so they aren't offered.
    await expect(page.getByRole('button', { name: 'Generate logs' })).toHaveCount(0);
    await expect(page.locator('[data-no-generator]')).toBeVisible();
    await expect(status.locator('[data-failure]')).toHaveCount(0);
    // No bus worker and no isolate.
    expect(requested.filter((p) => /\/assets\/(bus-worker|worker)-[\w-]+\.js$/.test(p))).toEqual(
      [],
    );
    expect(messages.filter((m) => m.type === 'error' && !probe(m))).toEqual([]);
  });

  test(`${name}: a parse completes, and its pages and its first 100 errors show`, async ({
    page,
  }) => {
    const editor = await openBuild(page, build);
    // 15,000 lines, every 100th not JSON: 150 errors, of which 100 are listed.
    await pick(page, 'made.ndjson', made(15_000, 100));
    await expect(editor.locator('output')).toHaveText('ready, 15000 lines parsed', {
      timeout: 30_000,
    });
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveText(
      '15,000 lines, 100% parsed',
    );
    const input = editor.locator('[data-viewer="input"]');
    await expect(input.locator('.viewer-row[data-line="2"] .viewer-text')).toHaveText(
      '{"n":2,"level":"warn"}',
    );
    // With no query the output is every record, paged from the engine.
    const output = editor.locator('[data-viewer="output"]');
    await expect(output.locator('.viewer-row[data-line="3"] .viewer-text')).toHaveText(
      '{"n":3,"level":"error"}',
    );
    await expect(output).toHaveAttribute('data-done', '');
    const summary = editor.locator('[data-panel="summary"]');
    await expect(summary).toHaveAttribute('data-records', '14850');
    await expect(summary).toHaveAttribute('data-errors', '150');
    // The engine sends each file's first 100 errors (decision 91), each with
    // the file's id (decision 89), so the list holds them, no more.
    const errors = editor.locator('[data-panel="errors"]');
    await expect(errors).toHaveAttribute('data-shown', '100');
    await expect(errors.locator('[data-error-line="100"]')).toHaveAttribute(
      'data-reason',
      'invalid_json',
    );
    await expect(errors.locator('[data-error-line="10000"]')).toHaveCount(1);
    await expect(errors.locator('[data-error-line="10100"]')).toHaveCount(0);

    // A query: the output is made again under the new plan (decision 88).
    await editor.getByRole('textbox', { name: 'Query' }).fill('level=error | count');
    await expect(output.locator('.viewer-row[data-line="1"] .viewer-text')).toHaveText(
      '{"count":4950}',
      { timeout: 15_000 },
    );

    // Another file: its id replaces the last one's, and the list holds its errors only.
    await pick(page, 'second.ndjson', made(300, 100));
    await expect(editor.locator('output')).toHaveText('ready, 300 lines parsed');
    await expect(errors).toHaveAttribute('data-shown', '3');
  });
}

/** The output file of `id`, as the writer worker keeps it in OPFS. */
const outputName = (id: string): string => `${encodeURIComponent(id)}.ndjson`;

for (const build of ['native', 'native-workers'] as const) {
  test(`${BUILDS[build].name}: opens a file another build stored, by its path`, async ({
    page,
  }) => {
    await openBuild(page, build);
    // As the Isoloop build's generator or "keep for later" leaves one in OPFS.
    const name = `stored-${build}.ndjson`;
    await page.evaluate(async (file) => {
      const root = await navigator.storage.getDirectory();
      const dir = await (
        await root.getDirectoryHandle('editor', { create: true })
      ).getDirectoryHandle('files', { create: true });
      const writer = await (await dir.getFileHandle(file, { create: true })).createWritable();
      await writer.write('{"s":1}\n{"s":2}\n');
      await writer.close();
    }, name);
    const editor = await openBuild(page, build);
    await page.getByRole('button', { name }).click();
    await expect(editor.locator('output')).toHaveText('ready, 2 lines parsed');
    await expect(page.locator('[data-current]')).not.toContainText('isn’t stored');
    await expect(
      editor.locator('[data-viewer="input"] .viewer-row[data-line="2"] .viewer-text'),
    ).toHaveText('{"s":2}');
  });

  test(`${BUILDS[build].name}: removes the output of closed tabs at start, and keeps an open tab’s`, async ({
    page,
  }) => {
    await openBuild(page, build);
    // Another tab holds `open-tab` open, as a page of any build does for its file.
    const other = await page.context().newPage();
    await openBuild(other, build);
    await other.evaluate(
      () =>
        new Promise<void>((held) => {
          void navigator.locks.request('editor-open:open-tab', () => {
            held();
            return new Promise(() => {});
          });
        }),
    );
    const names = ['closed-tab', 'open-tab'].map(outputName);
    await page.evaluate(async (outputs) => {
      const root = await navigator.storage.getDirectory();
      const dir = await (
        await root.getDirectoryHandle('editor', { create: true })
      ).getDirectoryHandle('output', { create: true });
      for (const name of outputs) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- two files
        const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
        // oxlint-disable-next-line eslint/no-await-in-loop -- two files
        await writer.write('{"a":1}\n');
        // oxlint-disable-next-line eslint/no-await-in-loop -- two files
        await writer.close();
      }
    }, names);
    await openBuild(page, build);
    const left = async () =>
      page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const dir = await (await root.getDirectoryHandle('editor')).getDirectoryHandle('output');
        const out: string[] = [];
        // values() isn't in the DOM's types.
        const entries = Reflect.apply(Reflect.get(dir, 'values'), dir, []) as AsyncIterable<{
          name: string;
        }>;
        for await (const entry of entries) out.push(entry.name);
        return out.toSorted();
      });
    await expect.poll(left).toEqual([outputName('open-tab')]);
    await other.close();
  });
}

test('native: writes the output to OPFS through the writer worker, and pages it from there', async ({
  page,
}) => {
  const editor = await openBuild(page, 'native');
  const text = '{"a":1}\n{"a":2}\n{"a":3}\n';
  await pick(page, 'three.ndjson', text);
  await expect(editor.locator('output')).toHaveText('ready, 3 lines parsed');
  const id = await page.locator('[data-current]').getAttribute('data-current');
  if (!id) throw new Error('no file open');
  // The main thread has no sync access handle: without the worker it'd be in memory.
  const stored = await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const dir = await (await root.getDirectoryHandle('editor')).getDirectoryHandle('output');
    return (await (await dir.getFileHandle(name)).getFile()).text();
  }, outputName(id));
  expect(stored).toBe(text);
  await expect(
    editor.locator('[data-viewer="output"] .viewer-row[data-line="3"] .viewer-text'),
  ).toHaveText('{"a":3}');
});

test('native: says so when another tab holds the file the engine writes', async ({ page }) => {
  // The next file's id, known before the page opens it: `newFileId` is
  // `crypto.randomUUID`, and this hands out the id the test sets.
  await page.addInitScript(() => {
    const random = crypto.randomUUID.bind(crypto);
    crypto.randomUUID = () => {
      const next: unknown = Reflect.get(globalThis, 'nextFileId');
      if (typeof next !== 'string') return random();
      Reflect.deleteProperty(globalThis, 'nextFileId');
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a test's id in UUID form
      return next as ReturnType<typeof crypto.randomUUID>;
    };
  });
  const editor = await openBuild(page, 'native');
  const id = '00000000-0000-4000-8000-00000000a7b0';
  const other = await page.context().newPage();
  await other.goto('./native/');
  await other.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const dir = await (
      await root.getDirectoryHandle('editor', { create: true })
    ).getDirectoryHandle('output', { create: true });
    const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
    Reflect.set(globalThis, 'heldWriter', writer);
  }, outputName(id));
  await page.evaluate((next) => Reflect.set(globalThis, 'nextFileId', next), id);
  await pick(page, 'held.ndjson', '{"a":1}\n{"a":2}\n');
  await expect(page.locator('[data-current]')).toHaveAttribute('data-current', id);
  await expect(editor.locator('output')).toHaveAttribute('data-blocked', 'open_elsewhere');
  await expect(editor.getByRole('alert')).toContainText('open in another tab');
  await other.close();
});

/** Lines in the full-quota file: about 14 MB, every record copied to the output in OPFS. */
const FULL_LINES = 100_000;
/** Chromium: the quota left above what the origin uses when the file opens, far less than the output. */
const ROOM = 2 * 1024 * 1024;
/** Firefox: the whole temporary storage limit, in KiB, far less than the output. */
const FIREFOX_LIMIT_KIB = 4096;

async function expectStorageFull(page: Page): Promise<void> {
  const editor = editorOf(page);
  const text =
    Array.from({ length: FULL_LINES }, (_, i) =>
      JSON.stringify({ i: i + 1, level: 'info', msg: `line ${i + 1} ${'x'.repeat(100)}` }),
    ).join('\n') + '\n';
  await pick(page, 'full.ndjson', text);
  await expect(editor.locator('output')).toHaveAttribute('data-blocked', 'no_space', {
    timeout: 30_000,
  });
  await expect(editor.getByRole('alert')).toHaveText(
    'Storage is full, so the parse stopped. Clearing stored files may free enough: then open the file again.',
  );
  // The input still pages, short of the file's end.
  await expect(
    editor.locator('[data-viewer="input"] .viewer-row[data-line="10"] .viewer-text'),
  ).toContainText('{"i":10,');
}

test('native: says storage is full when the output runs out of quota, and still pages the input', async ({
  page,
  browserName,
  baseURL,
  playwright,
}) => {
  test.skip(
    browserName === 'webkit',
    'WebKit has no way for a test to set its quota, and filling the real one would take gigabytes',
  );
  if (browserName === 'chromium') {
    await openBuild(page, 'native');
    const origin = new URL(baseURL ?? page.url()).origin;
    const usage = await page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: usage + ROOM });
    await expectStorageFull(page);
    await cdp.send('Storage.overrideQuotaForOrigin', { origin });
    return;
  }
  // The limit is a launch preference, so this test launches its own Firefox.
  const firefox = await playwright.firefox.launch({
    firefoxUserPrefs: { 'dom.quotaManager.temporaryStorage.fixedLimit': FIREFOX_LIMIT_KIB },
  });
  try {
    const limited = await (await firefox.newContext(baseURL ? { baseURL } : {})).newPage();
    await openBuild(limited, 'native');
    await expectStorageFull(limited);
  } finally {
    await firefox.close();
  }
});
