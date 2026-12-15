// A parse that stops because storage ran out says so (decision 78,
// isoloop/web#423): the engine publishes `blocked: 'no_space'` with the
// progress it had, the editor shows the message, and the input still pages.
// Chromium sets the origin's quota through the DevTools protocol
// (`Storage.overrideQuotaForOrigin`), and a write past it throws. Firefox
// takes a fixed storage limit as a preference at launch, and its sync access
// handle writes what fits and returns a shorter count, which the engine
// turns into the same error. WebKit has no way for a test to set its quota,
// and filling the real one would take gigabytes, so it skips; the engine's
// unit tests cover the code itself, short writes included. Each runs with the
// engine in its isolate and on the main thread, where its output goes through
// the writer worker (decision 80).
import type { Page } from '@playwright/test';
import { dropFile } from './drop.ts';
import { expect, test } from './fixtures.ts';

type Engine = 'isolate' | 'main';

/** Lines in the file: about 14 MB, every record copied to the output in OPFS. */
const LINES = 100_000;
/** Chromium: the quota left above what the origin uses when the file opens, far less than the output. */
const ROOM = 2 * 1024 * 1024;
/** Firefox: the whole temporary storage limit, in KiB, far less than the output. */
const FIREFOX_LIMIT_KIB = 4096;

/** Opens the editor, with the engine where `engine` says, and waits for it. */
async function openEditor(page: Page, engine: Engine) {
  await page.goto(`./?engine=${engine}`);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  return page.locator('[data-surface="editor"] [data-part="editor"]');
}

/**
 * Drops a 14 MB file held in memory, so only the engine's output counts
 * against the quota, and checks the editor says storage is full and the
 * input still pages, short of the file's end.
 */
async function expectStorageFull(page: Page): Promise<void> {
  const editor = page.locator('[data-surface="editor"] [data-part="editor"]');
  const file = await page.evaluateHandle((lines) => {
    const parts: string[] = [];
    for (let i = 1; i <= lines; i += 1)
      parts.push(JSON.stringify({ i, level: 'info', msg: `line ${i} ${'x'.repeat(100)}` }));
    return new File([`${parts.join('\n')}\n`], 'full.ndjson');
  }, LINES);
  await dropFile(page, file);

  await expect(editor.locator('output')).toHaveAttribute('data-blocked', 'no_space', {
    timeout: 30_000,
  });
  await expect(editor.getByRole('alert')).toHaveText(
    'Storage is full, so the parse stopped. Clearing stored files may free enough: then open the file again.',
  );

  // The input viewer still shows the lines parsed before the stop.
  const input = editor.locator('[data-viewer="input"]');
  for (const line of [10, 11])
    // oxlint-disable-next-line no-await-in-loop -- two rows
    await expect(input.locator(`.viewer-row[data-line="${line}"] .viewer-text`)).toContainText(
      `{"i":${line},`,
    );
  const total = async () => Number(await input.getAttribute('data-total'));
  await expect.poll(total).toBeGreaterThan(11);
  expect(await total()).toBeLessThan(LINES);
}

// On the main thread the engine writes through its writer worker (decision
// 80), whose full quota comes back as the same code.
for (const engine of ['isolate', 'main'] as const) {
  test(`engine=${engine}: says storage is full when the output runs out of quota, and still pages the input`, async ({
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
      await openEditor(page, engine);
      const origin = new URL(baseURL ?? page.url()).origin;
      const usage = await page.evaluate(
        async () => (await navigator.storage.estimate()).usage ?? 0,
      );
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
      await openEditor(limited, engine);
      await expectStorageFull(limited);
    } finally {
      await firefox.close();
    }
  });
}
