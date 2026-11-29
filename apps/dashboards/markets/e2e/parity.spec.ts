import { expect, test, type Page } from '@playwright/test';
import { inScope } from './scope';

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
    const [native, other] = await Promise.all([browser.newPage(), browser.newPage()]);
    const q = `?size=lite&speed=10&seed=7&for=${FOR_MS}`;
    await Promise.all([native.goto(`/native/${q}`), other.goto(`/${build}/${q}${extra}`)]);
    // DIAGNOSTICS for web#352 (draft PR, not to merge): sample the inspection
    // feed and the trades table every 250 ms on the Isoloop page.
    const diag = build === 'isoloop';
    if (diag) {
      await other.waitForFunction(() => 'kernel' in window);
      await other.evaluate(() => {
        const ins = window.kernel.inspect();
        const samples: unknown[] = [];
        const events: unknown[] = [];
        window.diag352 = { samples, events };
        ins.on((m) => {
          if (m.t !== 'beats') events.push({ at: Math.round(performance.now()), m });
        });
        const t0 = performance.now();
        const tick = (): void => {
          const s = ins.snapshot();
          const inner = document.querySelector('[data-slot="trades"] .trades .trades-inner');
          samples.push({
            t: Math.round(performance.now() - t0),
            rows: inner ? Math.round(inner.getBoundingClientRect().height / 22) : -1,
            isolates: s.isolates.map((i) => [
              i.id,
              i.state,
              i.pool ?? '',
              Math.round(performance.now() - i.lastBeatAt),
            ]),
            bus: s.bus.state,
            metrics: s.bus.metrics,
          });
          if (samples.length < 160) setTimeout(tick, 250);
        };
        tick();
      });
    }
    const [a, b] = await Promise.all([settledTable(native), settledTable(other)]);
    if (diag) {
      const data = await other.evaluate(() => window.diag352);
      const json = JSON.stringify({
        extra,
        ok: JSON.stringify(a) === JSON.stringify(b),
        total: [a.total, b.total],
        ...data,
      });
      await test
        .info()
        .attach(`diag${extra || '-default'}.json`, { body: json, contentType: 'application/json' });
      console.log(`DIAG352 ${extra || 'default'} ${json}`);
    }
    expect(a.total).toBeGreaterThan(50);
    expect(b).toEqual(a);
  });
}

declare global {
  interface Window {
    /** web#352 diagnostics, set by the parity test only. */
    diag352: { samples: unknown[]; events: unknown[] };
  }
}
