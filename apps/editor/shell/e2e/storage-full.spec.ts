// A parse that stops because storage ran out says so (decision 78,
// isoloop/web#423): the engine publishes `blocked: 'no_space'` with the
// progress it had, the editor shows the message, and the input still pages.
// Only Chromium lets a test set an origin's quota (the DevTools protocol's
// `Storage.overrideQuotaForOrigin`); Firefox and WebKit have no such switch,
// and filling their real quota would take gigabytes, so they skip. The
// engine's unit tests cover the code itself in every engine.
import { expect, test } from './fixtures.ts';

/** Lines in the file: about 14 MB, every record copied to the output in OPFS. */
const LINES = 100_000;
/** The quota left above what the origin uses when the file opens: far less than the output. */
const ROOM = 2 * 1024 * 1024;

test('says storage is full when the output runs out of quota, and still pages the input', async ({
  page,
  browserName,
  baseURL,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test set the quota');
  await page.goto('./');
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  const editor = page.locator('[data-surface="editor"] [data-part="editor"]');

  const usage = await page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', {
    origin: new URL(baseURL ?? page.url()).origin,
    quotaSize: usage + ROOM,
  });

  await page.evaluate((lines) => {
    type Kernel = { publish(topic: unknown, value: unknown): Promise<void> };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: Kernel;
      topics: Record<string, unknown> & { newFileId: () => string };
    };
    const parts: string[] = [];
    for (let i = 1; i <= lines; i += 1)
      parts.push(JSON.stringify({ i, level: 'info', msg: `line ${i} ${'x'.repeat(100)}` }));
    // In memory, so only the engine's output counts against the quota.
    const file = new File([`${parts.join('\n')}\n`], 'full.ndjson');
    void kernel.publish(topics['fileOpened'], {
      id: topics.newFileId(),
      name: file.name,
      size: file.size,
      file,
    });
  }, LINES);

  await expect(editor.locator('output')).toHaveAttribute('data-blocked', 'no_space', {
    timeout: 30_000,
  });
  await expect(editor.getByRole('alert')).toHaveText(
    'Storage is full, so the parse stopped. Clear stored files, then open the file again.',
  );

  const input = await page.evaluate(async () => {
    type Kernel = {
      request(topic: unknown, value: unknown): Promise<{ lines: string[]; total: number }>;
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: Kernel;
      topics: Record<string, unknown>;
    };
    return kernel.request(topics['resultsPage'], { of: 'input', from: 9, count: 2 });
  });
  expect(input.lines).toEqual([
    expect.stringContaining('{"i":10,'),
    expect.stringContaining('{"i":11,'),
  ]);
  expect(input.total).toBeGreaterThan(11);
  expect(input.total).toBeLessThan(LINES);

  await cdp.send('Storage.overrideQuotaForOrigin', {
    origin: new URL(baseURL ?? page.url()).origin,
  });
});
