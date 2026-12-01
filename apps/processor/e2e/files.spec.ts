import { expect, test, type Page } from '@playwright/test';

// The File processor (M3h decision 29), against the built app, in real time.
// Processors are placed at once from a declared load, never in the quarantine
// (isoloop#346); a consumer group per kind hands a stopped processor's
// unfinished files to the group again.

declare global {
  interface Window {
    files: import('../src/files/model').FileProcessor;
  }
}

const stat = (page: Page, id: string) => page.getByTestId(id);

async function drained(page: Page, timeout = 60_000): Promise<void> {
  await page.evaluate(() => window.files.setDials({ running: false }));
  await expect
    .poll(() => page.evaluate(() => window.files.outstanding().length), { timeout })
    .toBe(0);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./files/');
  await page.waitForFunction(() => window.files !== undefined);
});

test('files flow through: results, jobs per second and latency', async ({ page }) => {
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(stat(page, 'rate')).not.toHaveText('0.0', { timeout: 10_000 });
  await expect(stat(page, 'p50')).toHaveText(/^\d+ ms$/);
  await expect(page.locator('.recent tbody tr').first()).toBeVisible();
  // The filter narrows the latest results.
  await page.getByRole('searchbox', { name: 'Filter results' }).fill('hash');
  await expect(page.locator('.recent tbody tr').first().locator('td').nth(1)).toHaveText('Hash');
  await drained(page);
});

test('no processor is quarantined or measured at start', async ({ page, browserName }) => {
  // Playwright's WebKit stalls workers, which the balancer reads as spikes and quarantines.
  test.skip(browserName === 'webkit', 'Playwright WebKit stalls workers, which the balancer moves');
  await page.getByRole('button', { name: 'Start' }).click();
  // All eight sit in a balancer pool at once, and stay there past the 3 s the
  // balancer would have spent measuring them in its quarantine.
  await expect(page.locator('section[data-pool="balancer-1"] li.card')).toHaveCount(8, {
    timeout: 10_000,
  });
  // Sampled in the page, so a quarantine that flickered between checks would show.
  const seen = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let n = 0;
        const t = setInterval(() => {
          n += document.querySelectorAll(
            'section.column[data-kind="quarantine"], section.column[data-kind="measuring"]',
          ).length;
        }, 100);
        setTimeout(() => {
          clearInterval(t);
          resolve(n);
        }, 4_000);
      }),
  );
  expect(seen).toBe(0);
  await expect(page.locator('.log li[data-kind="measured"]')).toHaveCount(0);
  await drained(page);
});

test('no file is lost when processors move', async ({ page }) => {
  test.setTimeout(90_000);
  await page.evaluate(() => window.files.setDials({ running: true, rate: 30 }));
  await expect(page.locator('section[data-pool="balancer-1"] li.card')).toHaveCount(8, {
    timeout: 20_000,
  });
  // Every processor stopped and started again, twice.
  await page.getByRole('radio', { name: 'One pool' }).check();
  await page.waitForTimeout(3_000);
  await page.getByRole('radio', { name: 'Balancer' }).check();
  await page.waitForTimeout(3_000);
  await drained(page);
  const s = await page.evaluate(() => window.files.snapshot());
  expect(s.produced).toBeGreaterThan(100);
  // Nothing lost: every file made has a result.
  expect(s.done).toBe(s.produced);
  // At least once, not exactly once: a processor stopped between publishing a
  // result and committing its file does that file again. At most one per stop.
  const stops = s.log.filter((l) => l.kind !== 'mode').length + 8 * 2;
  expect(s.duplicates).toBeLessThanOrEqual(stops);
});

test('a poison file sends its processor to the quarantine', async ({ page, browserName }) => {
  // Playwright's WebKit stalls workers for half a second now and then (the
  // engine constraint the plant dashboard records too): the balancer reads
  // those as spikes and moves processors before the poison file comes.
  test.skip(browserName === 'webkit', 'Playwright WebKit stalls workers, which the balancer moves');
  test.setTimeout(240_000);
  await page.evaluate(() => window.files.setDials({ running: true, rate: 20 }));
  // Placed out of the quarantine first.
  await expect(page.locator('section[data-pool="balancer-1"] li.card')).toHaveCount(8, {
    timeout: 20_000,
  });
  // A trickle of poison files, about one a second, until the balancer names
  // an offender. A first spike is only noted, and a second within 60 s
  // quarantines (ADR 0017, amended for M3i): which processor gets two depends
  // on how the files fall, and a short burst often gives none two (web#372).
  // Its bisects move the others in only to be measured, shown as a Measuring
  // column, never as the quarantine. On bench machine 1 (Firefox, 20 runs),
  // the first offender came 17–44 s after the poison started, median 20 s
  // (web#372): 90 s is twice the slowest.
  await page.evaluate(() => window.files.setDials({ poison: 5 }));
  await expect(page.locator('section.column[data-kind="quarantine"] li.card').first()).toBeVisible({
    timeout: 90_000,
  });
  await page.evaluate(() => window.files.setDials({ poison: 0 }));
  // What the column shows is the balancer's word: an offender.
  const offenders = await page.evaluate(
    () =>
      (Reflect.get(window, 'balancer') as { placements(): { state: string }[] })
        .placements()
        .filter((p) => p.state === 'quarantined' || p.state === 'kept-apart').length,
  );
  expect(offenders).toBeGreaterThan(0);
  // Each poison file held its processor 2 s, and a first spike doesn't move
  // its processor out: on a 2-core runner the backlog takes a while to drain.
  await drained(page, 120_000);
});

// Faults on the balancer (M3j decision 10): poison, heavy and corrupt files,
// with the balancer's moves, quarantines and the kernel's restarts. Every file
// made still gets a result.
test('with faults on the balancer, no file is left without a result', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'Playwright WebKit stalls workers, which the balancer moves');
  test.setTimeout(300_000);
  await page.goto('./files/?maxWorkers=2');
  await page.waitForFunction(() => window.files !== undefined);
  await page.evaluate(() =>
    window.files.setDials({ running: true, rate: 20, poison: 1, heavy: 10, corrupt: 1 }),
  );
  await page.waitForTimeout(45_000);
  await page.evaluate(() => window.files.setDials({ poison: 0, heavy: 0, corrupt: 0 }));
  try {
    await drained(page, 180_000);
  } catch (e) {
    // What the kernel gave up on, and what's left, for the diagnosis.
    const left = await page.evaluate(() => ({
      givenUp: window.files.givenUp(),
      outstanding: window.files.outstanding().length,
      kinds: window.files.snapshot().kinds,
    }));
    test.info().annotations.push({ type: 'left', description: JSON.stringify(left) });
    throw e;
  }
  const s = await page.evaluate(() => window.files.snapshot());
  expect(s.produced).toBeGreaterThan(500);
  expect(s.done).toBe(s.produced);
  // Every crash is recorded with its reason: corrupt files crash their processor.
  const crashes = await page.evaluate(() => window.files.crashes());
  expect(crashes.some((c) => c.reason === 'error' && /corrupt/.test(c.message ?? ''))).toBe(true);
});

for (const mode of ['own', 'one'] as const) {
  test(`in "${mode}" placement nothing moves, poison or not`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.getByRole('radio', { name: mode === 'own' ? 'Own' : 'One pool' }).check();
    await page.evaluate(() => window.files.setDials({ running: true, rate: 20 }));
    await page.waitForTimeout(2_000);
    await page.evaluate(() => window.files.setDials({ poison: 100 }));
    await page.waitForTimeout(150);
    await page.evaluate(() => window.files.setDials({ poison: 0 }));
    await page.waitForTimeout(5_000);
    await expect(page.locator('.log li:not([data-kind="mode"])')).toHaveCount(0);
    await expect(page.locator('section.column[data-kind="quarantine"]')).toHaveCount(0);
    await drained(page);
  });
}

test('with Restarts at none, a crashed processor is given up at once, and Restart brings it back', async ({
  page,
}) => {
  test.setTimeout(60_000);
  // The control reloads the page with ?restarts= (restarts.ts).
  await page.getByTestId('restarts').selectOption('0');
  await expect(page).toHaveURL(/restarts=0/);
  await page.waitForFunction(() => window.files !== undefined);
  await page.evaluate(() => window.files.setDials({ running: true, rate: 20, corrupt: 50 }));
  const gaveUp = page.getByTestId('gave-up').first();
  await expect(gaveUp).toContainText('restarts off', { timeout: 30_000 });
  const card = page.locator('.card:has([data-testid="gave-up"])').first();
  const id = (await card.locator('.card-head strong').textContent()) ?? '';
  // The card by its name from here on: `card` resolves again at each use, and
  // another processor giving up in between would make it a different card.
  const same = page.locator('.card').filter({
    has: page.locator('.card-head strong', { hasText: new RegExp(`^${id}$`) }),
  });
  await page.evaluate(() => window.files.setDials({ corrupt: 0 }));
  await same.getByRole('button', { name: 'Restart' }).click();
  await expect(page.locator('.log li[data-kind="restart"]').first()).toContainText(id);
  // That processor's card loses its gave-up line once it runs again.
  await expect(same.getByTestId('gave-up')).toHaveCount(0, { timeout: 15_000 });
});
