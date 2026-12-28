// The Devtools switch on the bar, as on the dashboards: the Isoloop build has
// it and the native builds don't. Checking it reloads the page with
// `?devtools=1`, which opens the panel from `@isoloop/devtools` under the
// page's CSP, with the editor's isolates in its list. Without the flag there
// is no panel and the panel's code isn't fetched.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const bar = (page: Page) => page.getByRole('navigation', { name: 'Isoloop' });
const panel = (page: Page) => page.locator('[data-isoloop-devtools]');

// The page's browser check probes for module workers with a `data:` worker,
// which the CSP refuses (smoke.spec.ts); nothing else may print an error.
const probe = (m: { text: string }): boolean => m.text.includes('data:,') && /worker/i.test(m.text);

test('Isoloop: the switch opens the panel, with the editor’s isolates', async ({
  page,
  messages,
}) => {
  const fetched: string[] = [];
  page.on('request', (r) => fetched.push(new URL(r.url()).pathname));
  await page.goto('./');
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  const box = bar(page).getByRole('checkbox', { name: /Devtools/ });
  await expect(box).not.toBeChecked();
  await expect(panel(page)).toHaveCount(0);
  expect(fetched.filter((p) => p.includes('opt-in-'))).toEqual([]);

  await Promise.all([page.waitForURL(/[?&]devtools=1\b/), box.check()]);
  await expect(bar(page).getByRole('checkbox', { name: /Devtools/ })).toBeChecked();
  await panel(page).locator('button[data-health]').click();
  const isolates = panel(page).locator('[data-view="isolates"]');
  await expect(isolates).toBeVisible();
  await expect(isolates.locator('tr[data-isolate="isoloop-devtools"]')).toHaveAttribute(
    'data-state',
    'running',
  );
  await expect(isolates.locator('tr[data-isolate="engine"]')).toBeAttached();
  await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
    'data-engine',
    'ready',
  );
  expect(messages.filter((m) => m.type === 'error' && !probe(m))).toEqual([]);
});

for (const path of ['./native/', './native-workers/'])
  test(`${path}: no Devtools switch`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
      'data-engine',
      'ready',
    );
    await expect(bar(page)).toBeVisible();
    await expect(bar(page).getByRole('checkbox')).toHaveCount(0);
  });
