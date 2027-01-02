// The query box's input (M9 A4b, decisions 4 and 90). A query typed into the
// box compiles as you type: an invalid one shows its error under the box and
// publishes nothing, and a valid one is published on `query` with a fresh
// `planId` once typing pauses, which changes the output. The editor runs in
// an isolate and on the main thread; the engine in an isolate. A refused
// publish has no control on the page, so unit tests cover it (decision 97):
// the box's marks in editor/src/query/QueryBox.test.ts, and sending the plan
// again in publish.test.ts.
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
    // "N lines, P% parsed": the page opened the file, so it knows the share too.
    const lines = Number(/^([\d,]+) lines/.exec(parsed ?? '')?.[1]?.replaceAll(',', '') ?? NaN);
    expect(lines).toBeLessThan(3_000_000);
    expect(parsed).not.toContain('100% parsed');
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

  test(`editor=${editor}: a marked space stays in the error where its line wraps`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 800, height: 720 });
    await ready(page, editor);
    const error = box(page).locator('.query-error');
    // The missing value's mark is the space after `=`: its drawn width, how far it
    // reaches past the error's right edge, and the line it is on.
    const markedSpace = async (name: string) => {
      const text = `${name}= y`;
      await field(page).fill(text);
      await expect(error.locator('.query-text')).toHaveText(text);
      return error.evaluate((el) => {
        const rects = [...el.querySelector('.query-mark')!.getClientRects()];
        const { right, top } = el.getBoundingClientRect();
        return {
          width: rects.reduce((sum, r) => sum + r.width, 0),
          past: Math.max(...rects.map((r) => r.right - right)),
          line: Math.round((rects.at(-1)!.top - top) / 20),
        };
      });
    };
    const { width } = await markedSpace('x');
    expect(width).toBeGreaterThan(4);
    // Longer and longer names, past the one that fills the first line: where that
    // happens depends on the engine and its fonts.
    const lines = new Set<number>();
    for (let length = 60; length <= 120; length += 1) {
      // oxlint-disable-next-line no-await-in-loop
      const mark = await markedSpace('x'.repeat(length));
      expect(mark.width, `${length} characters`).toBeCloseTo(width, 0);
      expect(mark.past, `${length} characters`).toBeLessThanOrEqual(0.5);
      lines.add(mark.line);
    }
    // The sweep did cross the wrap.
    expect(lines.size).toBeGreaterThan(1);
  });
}

// Both orders of the last two events run in every browser, since browsers
// differ in it. Chromium's run with "compositionend" last composes through the
// DevTools protocol, as an IME does. Every other run sends the page its own events.
for (const last of ['input', 'compositionend'] as const)
  test(`editor=main: text being composed is published only once the composition ends, with "${last}" the last event (isoloop/web#442)`, async ({
    page,
    browserName,
  }) => {
    test.setTimeout(120_000);
    const ime = browserName === 'chromium' && last === 'compositionend';
    await ready(page, 'main');
    await openMade(page, 'short', 50);
    await outputDone(page, 50);
    await field(page).pressSequentially('n=5');
    await expect(box(page)).toHaveAttribute('data-plan', /.+/);
    const before = await box(page).getAttribute('data-plan');
    const cdp = ime ? await page.context().newCDPSession(page) : undefined;
    const fire = (events: [type: string, value?: string][]) =>
      field(page).evaluate((el, all) => {
        if (!(el instanceof HTMLInputElement)) throw new Error('no field');
        for (const [type, value] of all) {
          if (value !== undefined) el.value = value;
          el.dispatchEvent(
            type === 'input'
              ? new InputEvent(type, { bubbles: true })
              : new CompositionEvent(type, { bubbles: true }),
          );
        }
      }, events);

    if (cdp)
      await cdp.send('Input.imeSetComposition', { text: '6', selectionStart: 1, selectionEnd: 1 });
    else await fire([['compositionstart'], ['input', 'n=56']]);
    await expect(field(page)).toHaveValue('n=56');
    // Well past the pause: the text composed so far isn't published.
    await page.waitForTimeout(1_500);
    expect(await box(page).getAttribute('data-plan')).toBe(before);

    if (cdp) await cdp.send('Input.insertText', { text: '0' });
    else if (last === 'input') await fire([['compositionend', 'n=50'], ['input']]);
    else await fire([['input', 'n=50'], ['compositionend']]);
    await expect(field(page)).toHaveValue('n=50');
    await expect(box(page)).not.toHaveAttribute('data-plan', before ?? '');
    const plan = (await box(page).getAttribute('data-plan')) ?? '';
    await expect(output(page)).toHaveAttribute('data-plan', plan);
    await outputDone(page, 1);
    await expect(output(page).locator('.viewer-row[data-line="1"] .viewer-text')).toHaveText(
      '{"n":50}',
    );
    // Published once.
    await page.waitForTimeout(1_000);
    expect(await box(page).getAttribute('data-plan')).toBe(plan);
  });
