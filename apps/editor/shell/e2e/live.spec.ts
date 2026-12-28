// Against the deployed copy (LIVE_URL, after each deploy): each of the three
// builds loads both remotes from where the deploy put them, starts its engine
// and parses a file. The specs beside it run against the local build, whose
// policy and remote origins the deployed copy doesn't have (decision 14).
import { dropText } from './drop.ts';
import { expect, test } from './fixtures.ts';

const BUILDS = [
  { path: './', name: 'Isoloop' },
  { path: './native/', name: 'Native' },
  { path: './native-workers/', name: 'Native + worker' },
] as const;

for (const { path, name } of BUILDS) {
  test(`${name} starts, and parses a file`, async ({ page }) => {
    await page.goto(path);
    const status = page.getByRole('status');
    await expect(status.locator('[data-build]')).toHaveText(`Build: ${name}`);
    await expect(status.locator('[data-engine]')).toHaveAttribute('data-engine', 'ready', {
      timeout: 15_000,
    });
    const editor = page.locator('[data-surface="editor"] [data-part="editor"]');
    await expect(editor.locator('output')).toHaveAttribute('data-engine', 'ready', {
      timeout: 15_000,
    });
    await dropText(page, '{"n":1}\n{"n":2}\n{"n":3}\n');
    await expect(editor.locator('output')).toHaveText('ready, 3 lines parsed', {
      timeout: 15_000,
    });
  });
}
