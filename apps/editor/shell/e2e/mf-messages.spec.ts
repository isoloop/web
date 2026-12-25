// The status bar counts the `mf:` messages of its own page's workers only
// (isoloop/web#404). Two pages share one browser context, and each has its
// editor loaded from a remote that says it was built with an older Preact than
// the loader's, a version of its own per page, so a message says whose it is.
import type { BrowserContext, Page } from '@playwright/test';
import { LOCAL_BASES } from '../src/remotes.ts';
import { expect, test } from './fixtures.ts';

/** `preact`, `preact/hooks` and `preact/jsx-runtime`: one message each in a worker. */
const SHARED = 3;

const status = (page: Page) => page.getByRole('status');
const count = (page: Page) => status(page).locator('[data-mf-messages]');

/** Opens the page and waits until both parts, as isolates, are up. */
async function open(page: Page): Promise<void> {
  await page.goto('./?editor=isolate&engine=isolate');
  await expect(status(page).locator('[data-engine]')).toHaveAttribute('data-engine', 'ready');
  await expect(page.locator('[data-surface="editor"] [data-part="editor"] output')).toHaveAttribute(
    'data-engine',
    'ready',
  );
}

/**
 * Has the editor remote say it was built with the Preact `built.version`
 * names, in every worker that loads it from now on.
 */
async function rebuildEditor(context: BrowserContext, built: { version: string }): Promise<void> {
  await context.route(`${LOCAL_BASES.editor}assets/*localSharedImportMap*`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /\bversion:\s*(["'`])[\d.]+\1/g,
      `version:"${built.version}"`,
    );
    await route.fulfill({ response, body });
  });
}

/** The status bar's messages, on its tooltip, that name `version`. */
const naming = async (page: Page, version: string): Promise<number> =>
  ((await count(page).getAttribute('title')) ?? '')
    .split('\n')
    .filter((message) => message.includes(` ${version}, `)).length;

test('a page counts the mf: messages of its own workers, not of another tab’s', async ({
  page,
  context,
}) => {
  await open(page);
  await expect(count(page)).toHaveAttribute('data-mf-messages', '0');
  await expect(count(page)).toHaveText('No mf: warnings');

  const built = { version: '0.0.1' };
  await rebuildEditor(context, built);
  const other = await context.newPage();
  await open(other);
  await expect.poll(() => naming(other, '0.0.1')).toBe(SHARED);
  await expect(count(page)).toHaveAttribute('data-mf-messages', '0');

  // The check above can pass before a message from the other tab arrives. So
  // the first page's editor starts again and prints messages of its own, which
  // come after those: once they're counted, nothing else may be. They also
  // show that a restarted worker still reaches its page.
  built.version = '0.0.2';
  await page.locator('[data-controls="editor"] button[name="crash"]').click();
  await expect.poll(() => naming(page, '0.0.2')).toBe(SHARED);
  expect(await naming(page, '0.0.1')).toBe(0);
  await expect(count(page)).toHaveAttribute('data-mf-messages', String(SHARED));
  await expect(count(page)).toHaveText(`${SHARED} mf: warnings`);
  expect(await naming(other, '0.0.2')).toBe(0);
});
