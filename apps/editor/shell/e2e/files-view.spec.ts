// The file controls' two views, in every build and both placements of the
// editor: Open shows first, the switch shows one view at a time, a file
// dropped while Generate shows opens and leaves the view as it was, and the
// line naming the open file shows under both. In the Isoloop build,
// generating a file doesn't switch the view either. "Open a file" works from
// the keyboard.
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
    const pick = files.getByRole('button', { name: 'Open a file' });
    const generateView = generates
      ? files.getByRole('button', { name: 'Generate logs' })
      : files.locator('[data-no-generator]');

    // The build switch's current item has the selected fill: 3.7:1 against the header.
    await expect(
      page.getByRole('navigation', { name: 'Builds' }).locator('[aria-current="page"]'),
    ).toHaveCSS('background-color', 'rgb(75, 114, 176)');
    await expect(viewButton(page, 'Open')).toHaveAttribute('aria-pressed', 'true');
    await expect(viewButton(page, 'Generate')).toHaveAttribute('aria-pressed', 'false');
    await expect(pick).toBeVisible();
    await expect(files.locator('[data-stored]')).toBeVisible();
    await expect(generateView).toHaveCount(0);

    await showView(page, 'Generate');
    await expect(viewButton(page, 'Generate')).toHaveAttribute('aria-pressed', 'true');
    // With the pointer still on it, the pressed button shows as selected, not hovered.
    await expect(viewButton(page, 'Generate')).toHaveCSS('background-color', 'rgb(75, 114, 176)');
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

/** Tabs from the switch to "Open a file", presses `key`, and picks a file named `name`. */
async function pickWithKey(page: Page, key: 'Enter' | 'Space', name: string): Promise<void> {
  const files = filesRegion(page);
  await viewButton(page, 'Generate').focus();
  await page.keyboard.press('Tab');
  await expect(files.getByRole('button', { name: 'Open a file' })).toBeFocused();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 5_000 }),
    page.keyboard.press(key),
  ]);
  await chooser.setFiles({
    name,
    mimeType: 'application/x-ndjson',
    buffer: Buffer.from('{"n":1}\n{"n":2}\n'),
  });
  await expect(files.locator('[data-current]')).toContainText(`Open: ${name}`);
  await expect(files.locator('[data-busy]')).toHaveCount(0);
}

for (const { name, path } of PAGES) {
  test(`${name}: Tab reaches "Open a file", and Enter and Space open the file picker`, async ({
    page,
  }) => {
    // Playwright catches file pickers while something listens for them, and a
    // key press can open one before a listener added beside it takes effect.
    page.on('filechooser', () => {});
    await openPage(page, path);
    await pickWithKey(page, 'Enter', 'enter.ndjson');
    await pickWithKey(page, 'Space', 'space.ndjson');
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

test('the selected segment’s focus ring is white, to show on its fill', async ({ page }) => {
  await openPage(page, './');
  await viewButton(page, 'Generate').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(viewButton(page, 'Open')).toBeFocused();
  await expect(viewButton(page, 'Open')).toHaveCSS('outline-style', 'solid');
  await expect(viewButton(page, 'Open')).toHaveCSS('outline-width', '2px');
  await expect(viewButton(page, 'Open')).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
});
