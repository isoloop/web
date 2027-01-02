// The crash control in every build (M9 A7c1, decisions 12, 93 and 97), with
// the page's own controls and file input:
//
// - an engine in an isolate (Isoloop build) or in the page's worker (native +
//   worker) is restarted and resumes the file from its checkpoint, the
//   viewer showing its lines again; a fourth crash in a row stops it, on the
//   same presses in both builds;
// - an engine on the main thread (`?engine=main`, plain native) stops the
//   parse with `failed`, and nothing restarts it;
// - an editor in an isolate comes back; on the main thread (`?editor=main`,
//   both native builds) an error boundary shows why, and only a reload
//   brings it back.
import type { Page } from '@playwright/test';
import { LOCAL_BASES } from '../src/remotes.ts';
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
import { scrollTo } from './viewer-file.ts';

type Build = 'isoloop' | 'engine=main' | 'editor=main' | 'native' | 'native-workers';
const PATHS: Readonly<Record<Build, string>> = {
  isoloop: './',
  'engine=main': './?engine=main',
  'editor=main': './?editor=main',
  native: './native/',
  'native-workers': './native-workers/',
};
/** Where each build runs each part. */
const WHERE: Readonly<
  Record<Build, { engine: 'isolate' | 'main' | 'worker'; editor: 'isolate' | 'main' }>
> = {
  isoloop: { engine: 'isolate', editor: 'isolate' },
  'engine=main': { engine: 'main', editor: 'isolate' },
  'editor=main': { engine: 'isolate', editor: 'main' },
  native: { engine: 'main', editor: 'main' },
  'native-workers': { engine: 'worker', editor: 'main' },
};
const BUILDS: readonly Build[] = [
  'isoloop',
  'engine=main',
  'editor=main',
  'native',
  'native-workers',
];

const LINES = 2_000;
/** `lines` records, every 100th not JSON. */
const made = (lines: number): string =>
  Array.from({ length: lines }, (_, i) =>
    (i + 1) % 100 === 0
      ? `not json ${i + 1}`
      : JSON.stringify({ n: i + 1, level: ['info', 'warn', 'error'][i % 3], pad: 'x'.repeat(100) }),
  ).join('\n') + '\n';

const status = (page: Page) => page.getByRole('status');
const editorOf = (page: Page) => page.locator('[data-surface="editor"] [data-part="editor"]');
const control = (page: Page, part: 'engine' | 'editor', name: 'block' | 'crash') =>
  page
    .getByRole('group', { name: part === 'engine' ? 'Engine' : 'Editor' })
    .locator(`button[name="${name}"]`);

async function openBuild(page: Page, build: Build): Promise<void> {
  await page.goto(PATHS[build]);
  await expect(status(page).locator('[data-engine]')).toHaveAttribute('data-engine', 'ready');
}

/** Opens `text` with the page's file input, as a user picking a file. */
async function pick(page: Page, text: string, name = 'crash.ndjson'): Promise<void> {
  await page
    .getByRole('region', { name: 'Files' })
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'application/x-ndjson', buffer: Buffer.from(text) });
}

/** Waits until the status bar says the open file is parsed whole. */
const parsed = (page: Page, lines = LINES) =>
  expect(status(page).locator('[data-engine]')).toHaveText(
    `${lines.toLocaleString('en')} lines, 100% parsed`,
    { timeout: 60_000 },
  );

/** The input viewer's row for `line`, which shows once its page has come. */
const row = (page: Page, line: number) =>
  editorOf(page).locator(`.viewer-row[data-line="${line}"] .viewer-text`).first();

/** Presses the engine's Crash control once it's enabled. */
async function crashEngine(page: Page): Promise<void> {
  await expect(control(page, 'engine', 'crash')).toBeEnabled({ timeout: 20_000 });
  await control(page, 'engine', 'crash').click();
}

for (const build of BUILDS) {
  const where = WHERE[build];

  test(`${build}: the controls say what a crash does here, and wait for each part`, async ({
    page,
  }) => {
    await openBuild(page, build);
    /* oxlint-disable eslint/no-await-in-loop -- one part's controls, then the other's */
    for (const part of ['engine', 'editor'] as const) {
      await expect(
        page.getByRole('group', { name: part === 'engine' ? 'Engine' : 'Editor' }),
      ).toBeVisible();
      await expect(control(page, part, 'block')).toHaveAttribute(
        'title',
        `Keep the ${part} busy for 3 s`,
      );
      await expect(control(page, part, 'block')).toBeEnabled();
      await expect(control(page, part, 'crash')).toBeEnabled();
    }
    /* oxlint-enable eslint/no-await-in-loop */
    await expect(control(page, 'engine', 'crash')).toHaveAttribute(
      'title',
      {
        isolate: 'End the engine’s worker, as a crash would. Isoloop restarts it.',
        worker: 'End the engine’s worker. The page starts a new one from the last checkpoint.',
        main: 'Throw an error in the engine, on the main thread. Nothing restarts it.',
      }[where.engine],
    );
    await expect(control(page, 'editor', 'crash')).toHaveAttribute(
      'title',
      where.editor === 'isolate'
        ? 'End the editor’s worker, as a crash would. Isoloop restarts it.'
        : 'Throw an error while rendering. An error boundary catches it.',
    );
  });

  test(`${build}: the engine's crash does what decision 93 says`, async ({ page }) => {
    await openBuild(page, build);
    await pick(page, made(LINES));
    await parsed(page);
    await expect(row(page, 1)).toContainText('"n":1,');
    await crashEngine(page);
    if (where.engine === 'main') {
      // Nothing supervises it: the parse stops with `failed`, and nothing restarts it.
      await expect(editorOf(page).locator('output')).toHaveAttribute('data-blocked', 'failed');
      await expect(editorOf(page).getByRole('alert')).toHaveText(
        'The parse stopped on an error. Open the file again to start over.',
      );
      // The engine is still up: it takes the file again with no reload.
      await expect(editorOf(page).locator('output')).toHaveText(`ready, ${LINES} lines parsed`);
      await expect(status(page).locator('[data-failure]')).toHaveCount(0);
      await expect(status(page).locator('[data-restarts]')).toHaveCount(0);
      // Opening the file again starts over.
      await pick(page, made(LINES), 'again.ndjson');
      await parsed(page);
      await expect(editorOf(page).locator('output')).not.toHaveAttribute('data-blocked');
      return;
    }
    // Restarted: from its checkpoint, the file and the viewer back.
    await expect(status(page).locator('[data-restarts]')).toHaveText('Engine restarts: 1');
    await parsed(page);
    // Pages asked of the new engine come: lines the viewer never showed before the crash.
    await scrollTo(page, 1_501);
    await expect(editorOf(page).locator('output')).not.toHaveAttribute('data-blocked');
    await expect(status(page).locator('[data-failure]')).toHaveCount(0);
  });

  test(`${build}: the editor's crash does what decision 93 says`, async ({ page }) => {
    await openBuild(page, build);
    await pick(page, made(LINES));
    await parsed(page);
    await expect(control(page, 'editor', 'crash')).toBeEnabled();
    await control(page, 'editor', 'crash').click();
    if (where.editor === 'isolate') {
      // The kernel restarts it, and it comes back with the parse's values.
      await expect(editorOf(page).locator('output')).toHaveText(`ready, ${LINES} lines parsed`, {
        timeout: 20_000,
      });
      await expect(row(page, 1)).toContainText('"n":1,');
      await expect(control(page, 'editor', 'crash')).toBeEnabled();
      return;
    }
    const crashed = page.locator('[data-surface="editor"] [data-crashed="editor"]');
    await expect(crashed).toHaveText(
      'The editor crashed: the crash control threw while renderingReload the page to start it again.',
    );
    await expect(crashed.getByRole('button')).toHaveCount(0);
    await expect(editorOf(page)).toHaveCount(0);
    // A reload is the only way back: the controls are off, the shell and the engine work on.
    await expect(control(page, 'editor', 'crash')).toBeDisabled();
    await expect(control(page, 'editor', 'block')).toBeDisabled();
    await pick(page, made(500), 'after.ndjson');
    await parsed(page, 500);
  });
}

for (const build of ['engine=main', 'native'] as const) {
  test(`${build}: an engine crashed before any file says so, and a file opened then parses`, async ({
    page,
  }) => {
    await openBuild(page, build);
    await crashEngine(page);
    // The `failed` record names no file (decision 85): the editor says the engine threw before one.
    await expect(editorOf(page).locator('output')).toHaveAttribute('data-blocked', 'failed');
    await expect(editorOf(page).getByRole('alert')).toHaveText(
      'The engine threw an error before a file was open. Open a file to start a parse.',
    );
    await expect(editorOf(page).locator('.viewer-head [data-lines]')).toHaveText([
      'No file yet',
      'No output yet',
    ]);
    await pick(page, made(LINES));
    await parsed(page);
    await expect(editorOf(page).locator('output')).not.toHaveAttribute('data-blocked');
    await expect(editorOf(page).getByRole('alert')).toHaveCount(0);
  });
}

for (const build of ['isoloop', 'native-workers'] as const) {
  test(`${build}: a fourth crash in a row stops the engine, until a reload`, async ({ page }) => {
    await openBuild(page, build);
    /* oxlint-disable eslint/no-await-in-loop -- one crash, then its restart, before the next */
    for (let n = 1; n <= 3; n += 1) {
      await crashEngine(page);
      await expect(status(page).locator('[data-restarts]')).toHaveText(`Engine restarts: ${n}`);
    }
    /* oxlint-enable eslint/no-await-in-loop */
    await crashEngine(page);
    // The same reason in both builds: the crash control caused the last crash.
    await expect(status(page).locator('[data-failure="engine"]')).toHaveText(
      'The engine stopped: the crash control ended its worker',
    );
    await expect(control(page, 'engine', 'crash')).toBeDisabled();
    await expect(status(page).locator('[data-restarts]')).toHaveText('Engine restarts: 3');
  });
}

// The page says it on `parse.progress` with no file named: no record ever named one (isoloop/web#546).
for (const build of ['isoloop', 'native-workers'] as const) {
  test(`${build}: an engine down for good before any file says to reload, and a file opened then changes nothing`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await openBuild(page, build);
    const top = editorOf(page).locator('output');
    const alert = editorOf(page).getByRole('alert');
    const heads = editorOf(page).locator('.viewer-head [data-lines]');
    /* oxlint-disable eslint/no-await-in-loop -- one crash, then its restart, before the next */
    for (let n = 1; n <= 3; n += 1) {
      await crashEngine(page);
      await expect(status(page).locator('[data-restarts]')).toHaveText(`Engine restarts: ${n}`);
      await expect(top).toHaveText('ready, 0 lines parsed');
      await expect(alert).toHaveCount(0);
      await expect(heads).toHaveText(['No file yet', 'No output yet']);
    }
    /* oxlint-enable eslint/no-await-in-loop */
    await crashEngine(page);
    const down = async () => {
      await expect(status(page).locator('[data-failure="engine"]')).toHaveText(
        'The engine stopped: the crash control ended its worker',
      );
      await expect(alert).toHaveText('The engine stopped. Reload the page to start it again.');
      await expect(top).toHaveText('stopped, 0 lines parsed');
      await expect(top).toHaveAttribute('data-blocked', 'engine_down');
      // Nothing next to either viewer's title (isoloop/web#582).
      await expect(heads).toHaveText(['', '']);
    };
    await down();
    await pick(page, made(LINES));
    await expect(page.getByRole('region', { name: 'Files' }).locator('[data-current]')).toHaveCount(
      1,
    );
    // Longer than a page request waits for its reply: one asked for has failed since.
    await page.waitForTimeout(6_000);
    await down();
    await expect(page.locator('[data-unanswered]')).toHaveCount(0);
    // That file gets no progress, so the status bar counts no lines for it (isoloop/web#582).
    await expect(status(page).locator('[data-engine]')).toHaveCount(0);
  });
}

test('isoloop: a fourth crash in a row stops the editor, and the kernel’s Retry brings it back', async ({
  page,
}) => {
  await openBuild(page, 'isoloop');
  const crash = control(page, 'editor', 'crash');
  /* oxlint-disable eslint/no-await-in-loop -- one crash, then its restart, before the next */
  for (let n = 1; n <= 4; n += 1) {
    await expect(crash).toBeEnabled({ timeout: 20_000 });
    await crash.click();
    await expect(crash).toBeDisabled();
  }
  /* oxlint-enable eslint/no-await-in-loop */
  const failure = status(page).locator('[data-failure="editor"]');
  await expect(failure).toHaveText('The editor stopped: the crash control ended its worker');
  // The kernel's own fallback, in the surface: no app fallback replaces it.
  const retry = page.locator('[data-surface="editor"]').getByRole('button', { name: 'Retry' });
  await retry.click();
  await expect(editorOf(page).locator('output')).toHaveAttribute('data-engine', 'ready', {
    timeout: 20_000,
  });
  await expect(failure).toHaveCount(0);
  await expect(crash).toBeEnabled();
});

for (const build of ['native', 'native-workers'] as const) {
  test(`${build}: an engine that never starts says so, and no longer shows as starting`, async ({
    page,
  }) => {
    // Unreachable: in native + worker, the page tries three new workers first, by the restart rule.
    await page.context().route(`${LOCAL_BASES.engine}remoteEntry.js`, (route) => route.abort());
    await page.goto(PATHS[build]);
    const failure = status(page).locator('[data-failure="engine"]');
    await expect(failure).toHaveText(/^The engine didn’t start: \S/, { timeout: 30_000 });
    await expect(status(page).locator('[data-engine]')).toHaveCount(0);
    // Restarts count engines that started again, as in the Isoloop build: none here.
    await expect(status(page).locator('[data-restarts]')).toHaveCount(0);
  });
}

test('native + worker: never reports its own output file as open elsewhere after a crash mid-write', async ({
  page,
}) => {
  // As engine.spec.ts's test for the Isoloop build: the engine's worker is
  // ended three times while it holds a sync access handle on its output
  // file, and the new worker opens that file again at once.
  await page.context().route(`${LOCAL_BASES.engine}remoteEntry.js`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: HELD_SHIM + (await response.text()) });
  });
  await page.addInitScript(crashOnHeld, { channel: HELD_CHANNEL, kills: HELD_KILLS });
  await openBuild(page, 'native-workers');
  const lines = 120_000;
  await pick(page, made(lines), 'held.ndjson');
  await parsed(page, lines);
  await expect(editorOf(page).locator('output')).not.toHaveAttribute('data-blocked');
  await expect(status(page).locator('[data-restarts]')).toHaveText(
    `Engine restarts: ${HELD_KILLS}`,
  );
  const held = await heldOf(page);
  expect(held.killed).toBe(HELD_KILLS);
  expect(held.asked).toBeGreaterThan(HELD_KILLS);
});

test('native + worker: resumes after a crash while blocked, with an open of its output file in flight', async ({
  page,
}) => {
  test.setTimeout(120_000);
  // As engine.spec.ts's tests for the Isoloop build (isoloop/web#462), with
  // the page's Block and Crash controls: the shim has the engine open its
  // output file as the block starts, so every run crashes it with that open
  // in flight, and the new worker opens the same file.
  await page.context().route(`${LOCAL_BASES.engine}remoteEntry.js`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: pendingShim('block') + (await response.text()) });
  });
  await page.addInitScript(crashOnPending, { channel: PENDING_CHANNEL, busy: 'block' as const });
  await openBuild(page, 'native-workers');
  const lines = 120_000;
  await pick(page, made(lines), 'pending.ndjson');
  // Fails as soon as the editor shows a code, naming it, rather than on a timeout.
  const outcome = async () => {
    const blocked = await editorOf(page).locator('output').getAttribute('data-blocked');
    if (blocked) return blocked;
    const text = await status(page).locator('[data-engine]').textContent();
    return text?.endsWith(', 100% parsed') ? 'parsed' : 'parsing';
  };
  await expect.poll(outcome, { timeout: 60_000 }).not.toBe('parsing');
  expect(await outcome()).toBe('parsed');
  await parsed(page, lines);
  await expect(status(page).locator('[data-restarts]')).toHaveText('Engine restarts: 1');
  // It resumed from the last checkpoint, not from the file's start.
  const again = page
    .getByRole('complementary', { name: 'Measurements' })
    .locator('[data-metric="parsed-again"]');
  expect(Number(await again.getAttribute('data-value'))).toBeGreaterThan(0);
  // One kill, before the open settled. The new worker's third call was
  // let through: in Chromium that's a retry of its first open, refused until
  // the browser lets go of the file.
  expect(await pendingOf(page)).toEqual({ asked: 2, killed: 1, settled: 0 });
});
