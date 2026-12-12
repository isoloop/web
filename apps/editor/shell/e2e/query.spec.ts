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
}
