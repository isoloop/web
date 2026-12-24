// The architecture diagrams' own Export menu (../../architecture/). The viewer
// reads its fonts from a block in the page before any export, so a page
// without that block gives no file (isoloop/web#497). The page is served from
// the repo's files, since no build publishes it.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures.ts';

const DIR = fileURLToPath(new URL('../../architecture/', import.meta.url));

test('a diagram exports as an SVG file with its fonts inside', async ({ page, messages }) => {
  await page.route('**/architecture/*', (route) =>
    route.fulfill({ path: DIR + new URL(route.request().url()).pathname.split('/').at(-1) }),
  );
  await page.goto('./architecture/native.html');
  await page.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.locator('[data-format="svg"]').click(),
  ]);
  const svg = await readFile(await download.path(), 'utf8');
  expect(svg).toMatch(/^(<\?xml[^>]*>\s*)?<svg[\s>]/);
  expect(svg).toMatch(/@font-face\s*\{[^}]*url\(["']?data:font\/woff2;base64,/);
  expect(messages.filter((m) => m.type === 'error')).toEqual([]);
});
