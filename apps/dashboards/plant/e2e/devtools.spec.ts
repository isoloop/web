import { expect, test, type Page } from '@playwright/test';

// The devtools panel on the plant (M4b task 11): `?devtools=1` on the Isoloop
// build connects `@isoloop/devtools`, from npm, as built by Vite. The done
// when of M4b: the panel shows the isolates, the bus and a live log, keeps
// working while the bus restarts, and lists itself marked as devtools.
const any = { '~standard': {} };
const panel = (page: Page) => page.locator('[data-isoloop-devtools]');
const row = (page: Page, id: string) => panel(page).locator(`tr[data-isolate="${id}"]`);

async function open(page: Page): Promise<void> {
  await page.goto('/isoloop/?devtools=1');
  await panel(page).locator('button[data-health]').click();
  await expect(panel(page).locator('[data-view="isolates"]')).toBeVisible();
}

async function crashBus(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const ready = new Promise<void>((resolve) => {
      const off = window.kernel.on('bus:ready', (e) => {
        if (!e.first) {
          off();
          resolve();
        }
      });
    });
    window.kernel.debug.crashBus();
    await ready;
  });
}

/** Publishes a plant event with `text`, as a feed would. */
async function publishEvent(page: Page, text: string): Promise<void> {
  await page.evaluate(
    ([schema, line]) =>
      window.kernel.publish(
        { name: 'plant.events', schema },
        {
          id: `devtools-e2e-${Date.now()}`,
          machine: 'T1',
          kind: 'start',
          text: line,
          ts: Date.now(),
        },
      ),
    [any, text] as const,
  );
}

/**
 * Waits until the log's filtered tap is open. The panel opens it a moment
 * after Apply, and a tap shows only new records, so this publishes until the
 * two newest rows are both `text`. Through the tap on every topic, still open
 * until then, other topics' records come between them.
 */
async function filteredTapOpen(page: Page, publish: () => Promise<void>, text: string) {
  const rows = panel(page).locator('[data-log-table] tbody tr');
  await expect
    .poll(
      async () => {
        await publish();
        return (await rows.allTextContents()).slice(0, 2).filter((r) => r.includes(text)).length;
      },
      { intervals: [250], timeout: 15_000 },
    )
    .toBe(2);
}

test('without ?devtools=1 there is no panel and no panel isolate', async ({ page }) => {
  await page.goto('/isoloop/');
  await expect.poll(() => page.evaluate(() => window.kernel.isolates().length)).toBeGreaterThan(0);
  await expect(panel(page)).toHaveCount(0);
  expect(
    await page.evaluate(() => window.kernel.isolates().some((i) => i.id === 'isoloop-devtools')),
  ).toBe(false);
});

test('the panel lists the isolates, itself marked as devtools', async ({ page }) => {
  await open(page);
  await expect(row(page, 'isoloop-devtools')).toHaveAttribute('data-state', 'running');
  await expect(row(page, 'isoloop-devtools').locator('[data-devtools-self]')).toHaveText(
    'devtools',
  );
  const ids = await page.evaluate(() =>
    window.kernel
      .isolates()
      .map((i) => i.id)
      .filter((id) => id !== 'isoloop-devtools'),
  );
  expect(ids.length).toBeGreaterThan(0);
  await Promise.all(ids.slice(0, 5).map((id) => expect(row(page, id)).toBeAttached()));
});

test('the bus view shows the topics with their head offsets', async ({ page }) => {
  await open(page);
  await panel(page).locator('[data-tab="bus"]').click();
  const bus = panel(page).locator('[data-view="bus"]');
  await expect(bus.locator('[data-bus-state]')).toHaveAttribute('data-bus-state', 'running');
  await expect(bus.locator('tr[data-topic]')).not.toHaveCount(0);
  await expect(bus.locator('tr[data-topic] [data-head]').first()).toHaveText(/^\d+$/);
});

test('the log shows live records, and keeps going through a bus restart', async ({ page }) => {
  await open(page);
  await panel(page).locator('[data-tab="messages"], [data-tab="log"]').click();
  await expect(panel(page).locator('[data-log-table] tbody tr')).not.toHaveCount(0);

  await panel(page).locator('[data-log-filter]').fill('plant.events');
  await panel(page).locator('[data-log-apply]').click();
  const before = 'before the bus restart';
  await filteredTapOpen(page, () => publishEvent(page, before), before);
  await crashBus(page);
  await publishEvent(page, 'after the bus restart');
  await expect(
    panel(page).locator('[data-log-table] tbody tr', { hasText: 'after the bus restart' }),
  ).toHaveCount(1);
  // The panel itself came through the restart.
  await panel(page).locator('[data-tab="isolates"]').click();
  await expect(row(page, 'isoloop-devtools')).toHaveAttribute('data-state', 'running');
});

test('the bar’s Devtools switch reloads with ?devtools=1 and opens the panel; native has none', async ({
  page,
}) => {
  await page.goto('/isoloop/');
  const box = page.locator('.ui-bar').getByRole('checkbox', { name: /Devtools/ });
  await expect(box).not.toBeChecked();
  await expect(panel(page)).toHaveCount(0);
  await box.check();
  await expect(page).toHaveURL(/devtools=1/);
  await expect(page.locator('.ui-bar').getByRole('checkbox', { name: /Devtools/ })).toBeChecked();
  await expect(panel(page)).toHaveCount(1);
  // Off again: the flag goes, and so does the panel.
  await page
    .locator('.ui-bar')
    .getByRole('checkbox', { name: /Devtools/ })
    .uncheck();
  await expect(page).not.toHaveURL(/devtools=1/);
  await expect(panel(page)).toHaveCount(0);
  // The interactive page has the same switch; the native build has none.
  await page.goto('/interactive/isoloop/');
  await expect(page.locator('.ui-bar').getByRole('checkbox', { name: /Devtools/ })).toHaveCount(1);
  await page.goto('/native/');
  await expect(page.locator('.ui-devtools-switch')).toHaveCount(0);
});
