// The bus worker crashes, alone or with a part, in the Isoloop build
// (isoloop/web#517). The editor's topics are kept in memory, so the new bus
// starts without them: the page publishes the open file and the query again,
// and the engine its progress, counts, errors and checkpoint. The page has no
// control that crashes the bus, so the tests throw in its worker. An init
// script counts the buses that have loaded, so a test never takes what the
// page showed before the crash for what the new bus brought, and can hold a new bus
// before it loads. Two tests keep the bus's worker busy for good instead, until
// the kernel ends it. The query box of an editor that restarts is checked too
// (isoloop/web#539).
import type { Page, Worker } from '@playwright/test';
import { currentId, filesRegion } from './drop.ts';
import { expect, test } from './fixtures.ts';
import {
  errorList,
  killEditor,
  openMade,
  output,
  outputDone,
  pressCrash,
  summary,
  typeQuery,
} from './output-file.ts';
import { dropped, dropReplies, reads, readsSoFar } from './reads.ts';
import { scrollTo, viewer } from './viewer-file.ts';

const LINES = 60_000;

const engineText = (page: Page) => page.getByRole('status').locator('[data-engine]');
const field = (page: Page) => page.getByRole('textbox', { name: 'Query' });
const editor = (page: Page) => page.locator('[data-surface="editor"] [data-part="editor"]');
const lineOne = (page: Page) => output(page).locator('.viewer-row[data-line="1"] .viewer-text');
const heading = (page: Page) => output(page).locator('.viewer-head [data-lines]');
const keepButton = (page: Page) =>
  filesRegion(page).getByRole('button', { name: /keep for later/i });

const whole = (lines: number): string => `${lines.toLocaleString('en')} lines, 100% parsed`;
const parsed = (page: Page, lines: number) =>
  expect(engineText(page)).toHaveText(whole(lines), { timeout: 60_000 });

/**
 * An init script: `data-buses` on the page's root counts the bus workers that
 * said they're ready. While `data-hold-bus` is there, a new one gets none of
 * its messages, so it doesn't load; removing it sends them, in order.
 */
function busShim(): void {
  const Real = globalThis.Worker;
  globalThis.Worker = class extends Real {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      if (options?.name !== 'isoloop-bus') return;
      // Not before: a page has no root yet when an init script runs.
      const root = document.documentElement;
      this.addEventListener('message', (e: MessageEvent<unknown>) => {
        if (Reflect.get(Object(e.data), 't') === 'ready')
          root.dataset['buses'] = String(Number(root.dataset['buses'] ?? 0) + 1);
      });
      if (root.dataset['holdBus'] === undefined) return;
      const post = this.postMessage.bind(this);
      const held: Parameters<typeof post>[] = [];
      this.postMessage = (...args: unknown[]) => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the call's own arguments
        held.push(args as Parameters<typeof post>);
      };
      root.dataset['busHeld'] = '';
      new MutationObserver((_, seen) => {
        if (root.dataset['holdBus'] !== undefined) return;
        seen.disconnect();
        this.postMessage = post;
        for (const args of held) post(...args);
      }).observe(root, { attributes: true });
    }
  };
}

const buses = (page: Page): Promise<number> =>
  page.evaluate(() => Number(document.documentElement.dataset['buses'] ?? 0));

/** The bus's worker, by its script. */
function busOf(page: Page): Worker {
  const bus = page.workers().findLast((w) => /\/bus-worker-/.test(w.url()));
  if (!bus) throw new Error('no bus worker on the page');
  return bus;
}

/** Throws in the bus's worker, in a task of its own. */
const throwInBus = (page: Page): Promise<unknown> =>
  busOf(page).evaluate(
    () =>
      void setTimeout(() => {
        throw new Error('the bus crashes in this test');
      }, 0),
  );

/**
 * Crashes the bus, waits until a new one has loaded, and gives the page time
 * to show what that one brings. The wait can only make a check that follows
 * stricter: what comes later than it, `expect` waits for.
 */
async function crashBus(page: Page): Promise<void> {
  const before = await buses(page);
  await throwInBus(page);
  await expect.poll(() => buses(page), { timeout: 30_000 }).toBe(before + 1);
  await page.waitForTimeout(1_000);
}

/** Crashes the engine and waits for the restarted one, the page's `n`th. */
async function crashEngine(page: Page, n = 1): Promise<void> {
  await pressCrash(page, 'engine');
  await expect(page.locator('.status-bar [data-restarts]')).toHaveText(`Engine restarts: ${n}`, {
    timeout: 30_000,
  });
}

/**
 * Drops a file of 3,000 lines like `{"n":1,"f":"new"}`, and doesn't wait: the
 * page opens it once a bus has taken it.
 */
async function dropNew(page: Page): Promise<void> {
  const drop = await page.evaluateHandle(() => {
    const lines = Array.from({ length: 3_000 }, (_, n) => `{"n":${n + 1},"f":"new"}\n`);
    const data = new DataTransfer();
    data.items.add(new File([lines.join('')], 'new.ndjson'));
    return data;
  });
  await filesRegion(page).dispatchEvent('drop', { dataTransfer: drop });
}

async function open(page: Page, path = './'): Promise<void> {
  await page.addInitScript(busShim);
  await page.goto(path);
  await expect(engineText(page)).toHaveAttribute('data-engine', 'ready');
}

for (const path of ['./', './?engine=main', './?editor=main'])
  test(`${path}: a bus crash after the parse leaves the page as it was and reads nothing again`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, path);
    await openMade(page, 'errors', 20_000);
    // All but the two lines that aren't records.
    await outputDone(page, 19_998);
    const plan = await typeQuery(page, 'n=7');
    await expect(output(page)).toHaveAttribute('data-plan', plan);
    await outputDone(page, 1);
    const same = async () => {
      await parsed(page, 20_000);
      await expect(viewer(page)).toHaveAttribute('data-total', '20000');
      await expect(output(page)).toHaveAttribute('data-plan', plan);
      await expect(field(page)).toHaveValue('n=7');
      await outputDone(page, 1);
      await expect(lineOne(page)).toHaveText('{"n":7}');
      await expect(summary(page)).toHaveAttribute('data-records', '19998');
      await expect(summary(page)).toHaveAttribute('data-errors', '2');
      await expect(errorList(page)).toHaveAttribute('data-shown', '2');
      await expect(errorList(page)).not.toHaveAttribute('data-missed');
    };
    await same();
    await reads(page, 'count');
    await crashBus(page);
    await same();
    expect(await readsSoFar(page)).toBe(0);
    if (path === './?editor=main') return;

    // An editor that restarts has only what the new bus holds.
    await killEditor(page);
    await same();
  });

test('a bus crash with no file open: the engine shows as up, and the query stays for the next file', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  const plan = await typeQuery(page, 'n=7');
  await crashBus(page);
  await expect(engineText(page)).toHaveText('0 lines');
  await killEditor(page);
  await expect(editor(page).locator('output')).toHaveAttribute('data-engine', 'ready');
  await crashEngine(page);
  await expect(engineText(page)).toHaveText('0 lines');
  await openMade(page, 'short', 1_000);
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await outputDone(page, 1);
  await expect(lineOne(page)).toHaveText('{"n":7}');
});

for (const part of ['engine', 'editor'] as const)
  test(`the bus and the ${part} crash at once with no file open: both parts come back, and the next file parses under the query`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page);
    const plan = await typeQuery(page, 'n=7');
    const before = await buses(page);
    await throwInBus(page);
    await (part === 'engine' ? pressCrash(page, 'engine') : killEditor(page));
    await expect.poll(() => buses(page), { timeout: 30_000 }).toBe(before + 1);
    if (part === 'engine')
      await expect(page.locator('.status-bar [data-restarts]')).toHaveText('Engine restarts: 1');
    await expect(engineText(page)).toHaveText('0 lines');
    await expect(editor(page).locator('output')).toHaveAttribute('data-engine', 'ready');
    await openMade(page, 'short', 1_000);
    await expect(output(page)).toHaveAttribute('data-plan', plan);
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText('{"n":7}');
  });

test('an engine that crashes after the bus did parses the file again, under the query typed after it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  await openMade(page, 'long', LINES);
  await outputDone(page, LINES);
  const plan = await typeQuery(page, 'n=7');
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await outputDone(page, 1);
  await crashBus(page);
  await crashEngine(page);
  await parsed(page, LINES);
  // Lines the page never asked for before come from the restarted engine.
  await scrollTo(page, 30_000);
  await expect(keepButton(page)).toBeEnabled();
  // The file opened next has its own output, still under the query in the box.
  const next = await openMade(page, 'errors7', 9);
  await expect(output(page)).toHaveAttribute('data-file', next.id);
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await outputDone(page, 0);
  await parsed(page, 9);
});

for (const [first, second] of [
  ['bus', 'engine'],
  ['engine', 'bus'],
] as const)
  test(`the ${first} and then the ${second} crash at once partway through the parse: it reaches the end under the query`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page);
    await reads(page, 'slow');
    await openMade(page, 'long', LINES);
    await expect(engineText(page)).toHaveText(/ lines, [1-9]\d?% parsed$/);
    const plan = await typeQuery(page, 'n=59999');
    const before = await buses(page);
    const crash = {
      bus: () => throwInBus(page),
      engine: () => pressCrash(page, 'engine'),
    };
    await crash[first]();
    await crash[second]();
    await expect.poll(() => buses(page), { timeout: 30_000 }).toBe(before + 1);
    await expect(page.locator('.status-bar [data-restarts]')).toHaveText('Engine restarts: 1');
    await parsed(page, LINES);
    await expect(output(page)).toHaveAttribute('data-plan', plan);
    await outputDone(page, 1);
    await expect(lineOne(page)).toContainText('{"n":59999,');
    await expect(summary(page)).toHaveAttribute('data-records', String(LINES));
    await expect(keepButton(page)).toBeEnabled();
  });

test('the bus and the editor crash at once after the parse: the editor comes back with the file and its output', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  await openMade(page, 'errors', 20_000);
  const plan = await typeQuery(page, 'n=7');
  await outputDone(page, 1);
  const before = await buses(page);
  await throwInBus(page);
  await killEditor(page);
  await expect.poll(() => buses(page), { timeout: 30_000 }).toBe(before + 1);
  await expect(field(page)).toHaveValue('n=7');
  await expect(output(page)).toHaveAttribute('data-plan', plan);
  await outputDone(page, 1);
  await expect(lineOne(page)).toHaveText('{"n":7}');
  await expect(summary(page)).toHaveAttribute('data-records', '19998');
  await expect(errorList(page)).toHaveAttribute('data-shown', '2');
  await parsed(page, 20_000);
});

test('the error list keeps its lines over a bus crash, and says when a restarted editor is missing some', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  await openMade(page, 'errors', 20_000);
  await outputDone(page, 19_998);
  const both = async () => {
    await expect(errorList(page)).toHaveAttribute('data-shown', '2');
    // Longer than the list waits before it says it's missing some.
    await page.waitForTimeout(2_500);
    await expect(errorList(page)).toHaveAttribute('data-shown', '2');
    await expect(errorList(page)).not.toHaveAttribute('data-missed');
  };
  await both();
  await crashBus(page);
  await both();
  // The engine carries on from the file's end, so it has no error of its own to send again.
  await crashEngine(page);
  await parsed(page, 20_000);
  await crashBus(page);
  await both();
  await killEditor(page);
  await expect(errorList(page)).toHaveAttribute('data-missed', '');
  await expect(errorList(page)).toHaveAttribute('data-shown', '0');
  await expect(summary(page)).toHaveAttribute('data-errors', '2');
  // The new bus numbers records from 0 again: the next file's errors still show.
  await openMade(page, 'errors7', 9);
  await expect(errorList(page)).toHaveAttribute('data-shown', '1');
  await page.waitForTimeout(2_500);
  await expect(errorList(page)).not.toHaveAttribute('data-missed');
});

for (const path of ['./', './?engine=main', './?editor=main'])
  test(`${path}: a file opened and a query typed while the bus is down replace the ones before`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, path);
    await openMade(page, 'short', 2_000);
    const older = await typeQuery(page, 'n=7');
    await expect(output(page)).toHaveAttribute('data-plan', older);
    await outputDone(page, 1);
    const before = await currentId(page);

    const loaded = await buses(page);
    await page.evaluate(() => void (document.documentElement.dataset['holdBus'] = ''));
    await throwInBus(page);
    await expect(page.locator('html')).toHaveAttribute('data-bus-held', '');
    await dropNew(page);
    await field(page).fill('n=9');
    // Past the box's pause, so it has published while no bus runs. A slower box publishes later: still the newest.
    await page.waitForTimeout(1_000);
    expect(await currentId(page)).toBe(before);
    await page.evaluate(() => delete document.documentElement.dataset['holdBus']);
    await expect.poll(() => buses(page), { timeout: 30_000 }).toBe(loaded + 1);
    // The page opens the file once the new bus has it.
    await expect.poll(() => currentId(page), { timeout: 30_000 }).not.toBe(before);
    const id = (await currentId(page)) ?? '';

    const newest = async () => {
      await expect(field(page)).toHaveValue('n=9');
      await expect(output(page)).toHaveAttribute('data-file', id);
      await expect(output(page)).not.toHaveAttribute('data-plan', older);
      await outputDone(page, 1);
      await expect(lineOne(page)).toHaveText('{"n":9,"f":"new"}');
      await parsed(page, 3_000);
    };
    await newest();
    // The bus holds the newest too: a restarted editor and engine find nothing else.
    if (path !== './?editor=main') {
      await killEditor(page);
      await newest();
    }
    if (path !== './?engine=main') {
      await crashEngine(page);
      await newest();
      // That can still be what the page showed before the engine crashed. A
      // file opened now is parsed under the query the restarted engine got.
      const next = await openMade(page, 'short', 20);
      await expect(output(page)).toHaveAttribute('data-file', next.id);
      await outputDone(page, 1);
      await expect(lineOne(page)).toHaveText('{"n":9}');
    }
  });

/** Keeps the bus's worker busy for good, from a task of its own, so it answers nothing. */
const hangBus = (page: Page): Promise<unknown> =>
  busOf(page).evaluate(
    () =>
      void setTimeout(() => {
        for (;;);
      }, 0),
  );

for (const path of ['./', './?editor=main'])
  test(`${path}: a file dropped and a query typed while the bus’s worker hangs replace the ones before, once the kernel ends it`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, path);
    await openMade(page, 'short', 2_000);
    const older = await typeQuery(page, 'n=7');
    await expect(output(page)).toHaveAttribute('data-plan', older);
    await outputDone(page, 1);
    const before = await currentId(page);

    const loaded = await buses(page);
    await hangBus(page);
    // The page sends both to a bus that never answers. The editor on the main
    // thread sends its query from the page; the isolate's comes from its worker.
    await dropNew(page);
    await field(page).fill('n=9');
    // Past the box's pause. The kernel ends a bus that has been silent for 10 s.
    await page.waitForTimeout(1_000);
    expect(await currentId(page)).toBe(before);
    expect(await buses(page)).toBe(loaded);
    await expect.poll(() => buses(page), { timeout: 60_000 }).toBe(loaded + 1);
    // Time for an older file or query to follow them on the new bus: it can only make the checks stricter.
    await page.waitForTimeout(1_000);
    await expect.poll(() => currentId(page), { timeout: 30_000 }).not.toBe(before);
    await expect(output(page)).toHaveAttribute('data-file', (await currentId(page)) ?? '');
    await expect(output(page)).not.toHaveAttribute('data-plan', older);
    await parsed(page, 3_000);
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText('{"n":9,"f":"new"}');
    // The running engine ignores a query it has had, so only what the bus holds
    // shows an older one that came last: a restarted engine runs that.
    await crashEngine(page);
    const next = await openMade(page, 'short', 20);
    await expect(output(page)).toHaveAttribute('data-file', next.id);
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText('{"n":9}');
  });

for (const [act, text] of [
  ['typed', 'n=9'],
  ['only focused', 'n=7'],
] as const)
  test(`the bus and the editor crash at once: the restarted editor’s own box, ${act} before the query reaches it, shows ${text}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page);
    await openMade(page, 'short', 1_000);
    const older = await typeQuery(page, 'n=7');
    await outputDone(page, 1);
    const loaded = await buses(page);
    await page.evaluate(() => void (document.documentElement.dataset['holdBus'] = ''));
    await throwInBus(page);
    await pressCrash(page, 'editor');
    await expect(page.locator('html')).toHaveAttribute('data-bus-held', '');
    // The restarted editor has drawn its box: empty, since no bus has given it
    // the query yet. The crashed one's still held `n=7`.
    await expect(field(page)).toHaveValue('', { timeout: 30_000 });
    await expect(page.locator('[data-query]')).not.toHaveAttribute('data-plan');
    await field(page).focus();
    if (act === 'typed') await field(page).pressSequentially(text);
    await page.evaluate(() => delete document.documentElement.dataset['holdBus']);
    await expect.poll(() => buses(page), { timeout: 30_000 }).toBe(loaded + 1);
    // The plan of the box: the one from before, or the typed one's.
    const box = page.locator('[data-query]');
    const want = act === 'typed' ? new RegExp(`^(?!${older}$).+`) : older;
    await expect(box).toHaveAttribute('data-plan', want, { timeout: 30_000 });
    // Longer than the box's pause: nothing changes it after.
    await page.waitForTimeout(1_000);
    await expect(field(page)).toHaveValue(text);
    await expect(box).toHaveAttribute('data-plan', want);
    const plan = (await box.getAttribute('data-plan')) ?? '';
    await expect(output(page)).toHaveAttribute('data-plan', plan);
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText(`{"n":${text.slice(2)}}`);
  });

for (const path of ['./', './?engine=main'])
  test(`${path}: a stopped parse stays stopped after a bus crash, with no partial count`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await reads(page, 'slow');
    await typeQuery(page, '| count');
    await expect(lineOne(page)).toHaveText(/^\{"count":\d+\}$/);
    await expect(output(page)).not.toHaveAttribute('data-done');
    if (path === './') await reads(page, 'fail');
    else await pressCrash(page, 'engine');
    const stopped = async () => {
      await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'failed');
      await expect(editor(page).getByRole('alert')).toContainText('The parse stopped on an error.');
      await expect(heading(page)).toHaveText('Lines not shown');
      await expect(output(page)).toHaveAttribute('data-unavailable', 'incomplete_aggregate');
      await expect(output(page).locator('.viewer-row')).toHaveCount(0);
      await expect(summary(page)).toHaveAttribute('data-records', String(LINES));
    };
    await stopped();
    const before = await readsSoFar(page);
    await crashBus(page);
    await stopped();
    expect(await readsSoFar(page)).toBe(before);
    await killEditor(page);
    await stopped();
    if (path !== './') return;

    // A restarted engine counts again, as after any stop.
    await crashEngine(page);
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText(`{"count":${LINES}}`);
    await expect(editor(page).getByRole('alert')).toHaveCount(0);
  });

test('an engine that is down for good still shows as stopped after a bus crash', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  await openMade(page, 'short', 1_000);
  await outputDone(page, 1_000);
  for (const n of [1, 2, 3])
    // oxlint-disable-next-line eslint/no-await-in-loop -- one crash, then its restart, before the next
    await crashEngine(page, n);
  await pressCrash(page, 'engine');
  const down = async () => {
    await expect(page.locator('.status-bar [data-failure="engine"]')).toHaveText(
      'The engine stopped: the crash control ended its worker',
    );
    await expect(editor(page).locator('output')).toHaveAttribute('data-blocked', 'engine_down');
    await expect(editor(page).getByRole('alert')).toHaveText(
      'The engine stopped. Reload the page to start it again.',
    );
    await expect(editor(page).locator('output')).toHaveText('stopped, 1000 lines parsed');
    await parsed(page, 1_000);
  };
  await down();
  await crashBus(page);
  await down();
  await killEditor(page);
  await down();
});

test('an engine that went down for good before any file still shows as stopped after a bus crash', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  for (const n of [1, 2, 3])
    // oxlint-disable-next-line eslint/no-await-in-loop -- one crash, then its restart, before the next
    await crashEngine(page, n);
  await pressCrash(page, 'engine');
  const down = async () => {
    await expect(editor(page).getByRole('alert')).toHaveText(
      'The engine stopped. Reload the page to start it again.',
    );
    await expect(editor(page).locator('output')).toHaveText('stopped, 0 lines parsed');
  };
  await down();
  await crashBus(page);
  await down();
  await killEditor(page);
  await down();
});

/** Crashes the bus three times, which the kernel restarts it from. */
async function crashBusThrice(page: Page): Promise<void> {
  for (let n = 1; n <= 3; n += 1) {
    // oxlint-disable eslint/no-await-in-loop -- one crash, then its restart, before the next
    await crashBus(page);
    await expect(page.getByRole('status').locator('[data-failure]')).toHaveCount(0);
    // oxlint-enable eslint/no-await-in-loop
  }
}

/** Crashes the bus a fourth time, which leaves it down, and waits until the status bar says so, and only that. */
async function bringBusDown(page: Page): Promise<void> {
  await throwInBus(page);
  await expect
    .poll(() => page.workers().filter((w) => /\/bus-worker-/.test(w.url())).length)
    .toBe(0);
  await expect(page.getByRole('status').locator('[data-failure]')).toHaveText([
    'The bus stopped. Reload the page to start it again.',
  ]);
}

/** Longer than a page request waits for its reply, and than the wait before the next one. */
const PAST_REQUESTS_MS = 8_000;

for (const path of ['./', './?editor=main']) {
  test(`${path}: once the bus is down for good, a viewer scrolled to lines that hadn’t loaded promises none (isoloop/web#547)`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await crashBusThrice(page);
    const loaded = await buses(page);
    await bringBusDown(page);
    await expect(page.locator('.status-bar [data-failure="bus"]')).toBeVisible();
    const lists = (['input', 'output'] as const).map((of) => page.locator(`[data-viewer="${of}"]`));
    for (const list of lists)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one viewer, then the other
      await list.locator('.viewer-port').evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
    for (const list of lists)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one viewer, then the other
      await expect(list).not.toHaveAttribute('data-page-failed', '0', { timeout: 15_000 });
    await page.waitForTimeout(PAST_REQUESTS_MS);
    await expect(page.locator('[data-unanswered]')).toHaveCount(0);
    for (const list of lists) {
      // oxlint-disable eslint/no-await-in-loop -- one viewer, then the other
      await expect(list.locator(`.viewer-row[data-line="${LINES}"]`)).toHaveAttribute(
        'data-pending',
        '',
      );
      await expect(list.locator('[data-lines]')).toHaveText(`${LINES.toLocaleString('en')} lines`);
      // oxlint-enable eslint/no-await-in-loop
    }
    // No fifth bus: longer than the kernel waited before the last one.
    expect(await buses(page)).toBe(loaded);
    await dropNew(page);
    await expect(filesRegion(page)).toContainText('The bus is down');
    await expect(page.getByRole('status').locator('[data-failure]')).toHaveText([
      'The bus stopped. Reload the page to start it again.',
    ]);
  });

  test(`${path}: a whole count whose final line never came shows no lines once the bus is down for good (isoloop/web#547)`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await crashBusThrice(page);
    await dropReplies(page, JSON.stringify(`{"count":${LINES}}`));
    await typeQuery(page, '| count');
    await outputDone(page, 1);
    await expect.poll(() => dropped(page)).toBeGreaterThan(0);
    await expect(lineOne(page)).toHaveText('');
    await expect(heading(page)).toHaveText('1 lines');
    await bringBusDown(page);
    const gone = async () => {
      await expect(heading(page)).toHaveText('Lines not shown', { timeout: 20_000 });
      await expect(output(page)).toHaveAttribute('data-unavailable', 'incomplete_aggregate');
      await expect(output(page).locator('.viewer-row')).toHaveCount(0);
      await expect(page.locator('[data-unanswered]')).toHaveCount(0);
    };
    await gone();
    await page.waitForTimeout(PAST_REQUESTS_MS);
    await gone();
  });

  test(`${path}: a whole count stays once the bus is down for good`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, path);
    await openMade(page, 'long', LINES);
    await outputDone(page, LINES);
    await typeQuery(page, '| count');
    await outputDone(page, 1);
    await expect(lineOne(page)).toHaveText(`{"count":${LINES}}`);
    await crashBusThrice(page);
    await bringBusDown(page);
    await page.waitForTimeout(PAST_REQUESTS_MS);
    await expect(heading(page)).toHaveText('1 lines');
    await expect(lineOne(page)).toHaveText(`{"count":${LINES}}`);
  });
}
