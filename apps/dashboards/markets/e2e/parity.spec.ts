import { expect, test, type Page } from '@playwright/test';
import { inScope } from './scope';
import { allRows, collect, instrument, sample } from './diag';

const ROW = 22;
/** Recording time to replay: at 10× it plays in 2 s, then the table stops growing. */
const FOR_MS = 20_000;

/** The trades table, once the replay has ended: row count, oldest and newest rows. */
async function settledTable(
  page: Page,
): Promise<{ total: number; oldest: string[]; newest: string[] }> {
  const table = page.locator('[data-slot="trades"] .trades');
  const height = async (): Promise<number> =>
    (await table.locator('.trades-inner').boundingBox())?.height ?? 0;
  // Settled: the same height twice, a second apart.
  let last = -1;
  await expect
    .poll(
      async () => {
        const h = await height();
        const same = h > 0 && h === last;
        last = h;
        return same;
      },
      { timeout: 20_000, intervals: [1_000] },
    )
    .toBe(true);
  const total = Math.round(last / ROW);
  // exchange, side, price, size: every cell but the wall-clock time
  const read = async (from: number, to: number): Promise<string[]> => {
    await table.evaluate((el, top) => {
      el.scrollTop = top;
    }, from * ROW);
    const cells = async (): Promise<string[]> =>
      table.evaluate(
        (el, [a, b]) =>
          [...el.querySelectorAll<HTMLElement>('.trade')]
            .map((r) => ({ row: Number(r.dataset['row']), r }))
            .filter((x) => x.row >= (a ?? 0) && x.row < (b ?? 0))
            .toSorted((x, y) => x.row - y.row)
            .map((x) =>
              [...x.r.children]
                .slice(1)
                .map((c) => c.textContent)
                .join(' '),
            ),
        [from, to],
      );
    // On Isoloop the scroll reaches the isolate first; wait for the window.
    await expect.poll(async () => (await cells()).length).toBe(to - from);
    return cells();
  };
  const newest = await read(0, 5);
  const oldest = await read(total - 5, total);
  return { total, oldest, newest };
}

// Every build and placement renders what native React renders (M3b tasks 15
// and 16b, M3f decisions 2 and 3).
const OTHERS = [
  ...inScope([
    'isoloop',
    'native-workers',
    'native-mixed',
    'isoloop-preact',
    'native-preact',
    'mixed',
  ] as const).map((build) => [build, ''] as const),
  ['isoloop', '&placement=matched'],
  ['isoloop', '&placement=one'],
] as const;

for (const [build, extra] of OTHERS) {
  test(`${build}${extra} renders the same data as native from the replay source`, async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const [native, other] = await Promise.all([browser.newPage(), browser.newPage()]);
    const q = `?size=lite&speed=10&seed=7&for=${FOR_MS}`;
    // DIAGNOSTICS for isoloop#540 and web#366 (draft PR, not to merge).
    const diag = build === 'isoloop';
    if (diag) await instrument(other);
    const t0 = Date.now();
    await Promise.all([native.goto(`/native/${q}`), other.goto(`/${build}/${q}${extra}`)]);
    if (diag) await sample(other);
    const a = await settledTable(native);
    expect(a.total).toBeGreaterThan(50);
    let ok = false;
    try {
      // A worker many isolates share can be held up for a second or two on a
      // slow machine (web#352), and a table that stops growing for that long
      // reads as settled. So the other build is read again until it matches.
      await expect(async () => {
        expect(await settledTable(other)).toEqual(a);
      }).toPass({ timeout: 45_000, intervals: [1_000] });
      ok = true;
    } finally {
      if (diag) {
        const { data, summary } = await collect(other);
        const b = await settledTable(other).catch(() => ({ total: -1 }));
        const rows = ok
          ? null
          : { native: await allRows(native, a.total), other: await allRows(other, b.total) };
        const name = `${extra || 'own'}-r${test.info().retry}`;
        const info = {
          extra,
          ok,
          retry: test.info().retry,
          startedAt: t0,
          total: [a.total, b.total],
          summary,
        };
        await test.info().attach(`diag-${name}.json`, {
          body: JSON.stringify({ ...info, rows, data }),
          contentType: 'application/json',
        });
        console.log(`DIAG540 ${name} ${JSON.stringify(info)}`);
        if (rows) console.log(`DIAG366ROWS ${name} ${JSON.stringify(rows)}`);
      }
    }
  });
}

// DIAGNOSTICS for isoloop#540: one page alone, to see which one fills the runner's CPU.
for (const path of ['native/', 'isoloop/', 'isoloop/&placement=one'] as const) {
  test(`diag solo ${path}`, async ({ page }) => {
    test.skip(!process.env['DIAG_SOLO'], 'diagnostics only');
    test.setTimeout(60_000);
    const [p, extra = ''] = path.split('/');
    await instrument(page);
    const t0 = Date.now();
    await page.goto(`/${p}/?size=lite&speed=10&seed=7&for=${FOR_MS}${extra}`);
    if (p === 'isoloop') await sample(page);
    const a = await settledTable(page);
    await page.waitForTimeout(Math.max(0, t0 + 8_000 - Date.now()));
    const { summary } = await collect(page);
    console.log(
      `DIAG540 solo:${path}-r${test.info().retry} ${JSON.stringify({ ok: true, startedAt: t0, total: [a.total], summary })}`,
    );
  });
}
