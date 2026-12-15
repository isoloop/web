// The file controls' two views, in every build and both placements of the
// editor: Open shows first, the switch shows one view at a time, a file
// dropped while Generate shows opens and leaves the view as it was, and the
// line naming the open file shows under both. In the Isoloop build,
// generating a file doesn't switch the view either.
import type { Locator, Page } from '@playwright/test';
import { dropText, filesRegion, showView } from './drop.ts';
import { expect, test } from './fixtures.ts';

const PAGES = [
  { name: 'Isoloop, editor in an isolate', path: './', generates: true },
  { name: 'Isoloop, editor on the main thread', path: './?editor=main', generates: true },
  { name: 'Native', path: './native/', generates: false },
  { name: 'Native + worker', path: './native-workers/', generates: false },
] as const;

const viewButton = (page: Page, view: 'Open' | 'Generate'): Locator =>
  filesRegion(page)
    .getByRole('group', { name: 'Open or generate' })
    .getByRole('button', { name: view, exact: true });

async function openPage(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
}

for (const { name, path, generates } of PAGES) {
  test(`${name}: shows Open first, and one view at a time`, async ({ page }) => {
    await openPage(page, path);
    const files = filesRegion(page);
    const pick = files.getByText('Open a file');
    const generateView = generates
      ? files.getByRole('button', { name: 'Generate logs' })
      : files.locator('[data-no-generator]');

    await expect(viewButton(page, 'Open')).toHaveAttribute('aria-pressed', 'true');
    await expect(viewButton(page, 'Generate')).toHaveAttribute('aria-pressed', 'false');
    await expect(pick).toBeVisible();
    await expect(files.locator('[data-stored]')).toBeVisible();
    await expect(generateView).toHaveCount(0);

    await showView(page, 'Generate');
    await expect(viewButton(page, 'Generate')).toHaveAttribute('aria-pressed', 'true');
    // With the pointer still on it, the pressed button shows as selected, not hovered.
    await expect(viewButton(page, 'Generate')).toHaveCSS('background-color', 'rgb(58, 74, 99)');
    await expect(viewButton(page, 'Open')).toHaveAttribute('aria-pressed', 'false');
    await expect(generateView).toBeVisible();
    await expect(pick).toHaveCount(0);
    await expect(files.locator('[data-stored]')).toHaveCount(0);

    await showView(page, 'Open');
    await expect(pick).toBeVisible();
    await expect(generateView).toHaveCount(0);
  });

  test(`${name}: opens a file dropped while Generate shows, and stays on Generate`, async ({
    page,
  }) => {
    await openPage(page, path);
    await showView(page, 'Generate');
    await dropText(page, '{"n":1}\n{"n":2}\n', 'dropped-on-generate.ndjson');
    await expect(filesRegion(page).locator('[data-current]')).toContainText(
      'Open: dropped-on-generate.ndjson',
    );
    await expect(viewButton(page, 'Generate')).toHaveAttribute('aria-pressed', 'true');
    await showView(page, 'Open');
    await expect(filesRegion(page).locator('[data-current]')).toContainText(
      'Open: dropped-on-generate.ndjson',
    );
  });
}

test('generating a file leaves the Generate view showing', async ({ page }) => {
  await openPage(page, './');
  await showView(page, 'Generate');
  await filesRegion(page).getByRole('button', { name: 'Generate logs' }).click();
  await expect(filesRegion(page).locator('[data-current]')).toContainText('Open: logs-1mib-', {
    timeout: 30_000,
  });
  await expect(viewButton(page, 'Generate')).toHaveAttribute('aria-pressed', 'true');
  await expect(filesRegion(page).getByRole('button', { name: 'Generate logs' })).toBeVisible();
});

test('Tab goes from the switch to the shown view’s controls', async ({ page }) => {
  await openPage(page, './');
  await viewButton(page, 'Open').focus();
  await page.keyboard.press('Tab');
  await expect(viewButton(page, 'Generate')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(filesRegion(page).getByLabel('Size')).toBeFocused();
});
