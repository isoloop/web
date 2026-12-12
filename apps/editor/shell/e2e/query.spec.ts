// The query box's input (M9 A4b, decisions 4 and 90). A query typed into the
// box compiles as you type: an invalid one shows its error under the box and
// publishes nothing, and a valid one is published on `query` with a fresh
// `planId` once typing pauses, which changes the output. The editor runs in
// an isolate and on the main thread; the engine in an isolate.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { openMade, output, outputDone } from './output-file.ts';

const ready = async (page: Page, editor: string): Promise<void> => {
  await page.goto(`./?editor=${editor}&engine=isolate`);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
};

// A locator reaches into the isolate's shadow root.
const box = (page: Page) => page.locator('[data-query]');
const field = (page: Page) => page.getByRole('textbox', { name: 'Query' });

// How far the page scrolls sideways, and where each viewer ends.
const widths = async (page: Page) => {
  const right = (viewer: string): Promise<number> =>
    page
      .locator(`[data-viewer="${viewer}"] .viewer-port`)
      .evaluate((el) => el.getBoundingClientRect().right);
  return {
    overflow: await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    input: await right('input'),
    output: await right('output'),
  };
};

for (const editor of ['isolate', 'main'] as const) {
  test(`editor=${editor}: a typed query changes the output`, async ({ page }) => {
    test.setTimeout(120_000);
    await ready(page, editor);
    await openMade(page, 'short', 2_000);
    // No plan yet: the engine's output is every record, as it is.
    await outputDone(page, 2_000);
    await expect(box(page)).not.toHaveAttribute('data-plan');

    // Typed key by key: every prefix from `n=` on is valid, so only the pause publishes.
    await field(page).pressSequentially('n=5');
    await expect(box(page)).toHaveAttribute('data-plan', /.+/);
    const planId = await box(page).getAttribute('data-plan');
    await expect(output(page)).toHaveAttribute('data-plan', planId ?? '', { timeout: 30_000 });
    await outputDone(page, 1);
    await expect(output(page).locator('.viewer-row[data-line="1"] .viewer-text')).toHaveText(
      '{"n":5}',
    );
  });

  test(`editor=${editor}: an invalid query shows its error and leaves the output as it is`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await ready(page, editor);
    await openMade(page, 'short', 2_000);
    await field(page).pressSequentially('n=7');
    await expect(box(page)).toHaveAttribute('data-plan', /.+/);
    const planId = await box(page).getAttribute('data-plan');
    await expect(output(page)).toHaveAttribute('data-plan', planId ?? '', { timeout: 30_000 });
    await outputDone(page, 1);

    // The parser's own message, with the value it's about marked.
    await field(page).pressSequentially(',8');
    await expect(box(page)).toHaveAttribute('data-state', 'invalid');
    await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
    const error = box(page).locator('.query-error');
    await expect(error).toContainText('quote it: "7,8"');
    await expect(error.locator('.query-mark')).toHaveText('7,8');
    // Well past the pause, nothing new was published: the box and the output keep the last plan.
    await page.waitForTimeout(1_500);
    await expect(box(page)).toHaveAttribute('data-plan', planId ?? '');
    await expect(output(page)).toHaveAttribute('data-plan', planId ?? '');
    await expect(output(page).locator('.viewer-row[data-line="1"] .viewer-text')).toHaveText(
      '{"n":7}',
    );
  });

  test(`editor=${editor}: a query typed during a parse is published and runs`, async ({ page }) => {
    test.setTimeout(240_000);
    await ready(page, editor);
    // Progress records keep coming while this parses, each one drawing the editor again.
    await openMade(page, 'short', 3_000_000);
    await field(page).pressSequentially('n=2999999');
    await expect(box(page)).toHaveAttribute('data-plan', /.+/);
    // Published before the parse reached the end.
    const parsed = await page.getByRole('status').locator('[data-engine]').textContent();
    expect(Number(parsed?.replace(/\D/g, ''))).toBeLessThan(3_000_000);
    const planId = await box(page).getAttribute('data-plan');
    await expect(output(page)).toHaveAttribute('data-plan', planId ?? '', { timeout: 30_000 });
    await outputDone(page, 1);
    await expect(output(page).locator('.viewer-row[data-line="1"] .viewer-text')).toHaveText(
      '{"n":2999999}',
    );
  });

  test(`editor=${editor}: a long invalid query leaves the page's width as it is`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 800, height: 720 });
    await ready(page, editor);
    await openMade(page, 'short', 2_000);
    await outputDone(page, 2_000);
    const before = await widths(page);
    expect(before.overflow).toBeLessThanOrEqual(0);

    // Two errors of 150 characters or more: words with a bare one at the end,
    // and one value with no spaces, which the message quotes back.
    const words = `${'level=error service=api '.repeat(20).slice(0, 147)} oops`;
    const unbroken = `level=${'x'.repeat(200)},y`;
    for (const text of [words, unbroken]) {
      // oxlint-disable-next-line no-await-in-loop
      await field(page).fill(text);
      // oxlint-disable-next-line no-await-in-loop
      await expect(box(page).locator('.query-text')).toHaveText(text);
      // oxlint-disable-next-line no-await-in-loop
      const after = await widths(page);
      expect(after.overflow).toBeLessThanOrEqual(0);
      expect(after.input).toBeCloseTo(before.input, 0);
      expect(after.output).toBeCloseTo(before.output, 0);
    }
  });
}

// Only on the main thread: the editor publishes there through the shell's
// kernel, where the spec can refuse it. An isolate's publish has no such hook.
test('editor=main: a refused publish is marked, and its plan is not named', async ({ page }) => {
  test.setTimeout(120_000);
  await ready(page, 'main');
  await field(page).pressSequentially('n=5');
  await expect(box(page)).toHaveAttribute('data-plan', /.+/);
  await expect(box(page)).not.toHaveAttribute('data-publish-failed');
  const accepted = (await box(page).getAttribute('data-plan')) ?? '';

  // From here on the bus refuses `query`; every other topic goes through.
  await page.evaluate(() => {
    type Publish = (topic: { name: string }, value: unknown, opts?: unknown) => Promise<void>;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: { publish: Publish };
      topics: { query: { name: string } };
    };
    const real = kernel.publish.bind(kernel);
    kernel.publish = (topic, value, opts) => {
      if (topic.name !== topics.query.name) return real(topic, value, opts);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what the query box publishes
      Reflect.set(globalThis, 'refusedPlan', (value as { planId: string }).planId);
      return Promise.reject(new Error('bus_unavailable'));
    };
  });
  await field(page).fill('n=6');
  await expect(box(page)).toHaveAttribute('data-publish-failed', '');
  const refused = await page.evaluate(() => String(Reflect.get(globalThis, 'refusedPlan')));
  expect(refused).not.toBe(accepted);
  await expect(box(page)).toHaveAttribute('data-plan', accepted);
});
