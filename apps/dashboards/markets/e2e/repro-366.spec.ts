/* oxlint-disable no-await-in-loop, typescript/no-non-null-assertion -- diagnostics, not to merge */
// DIAGNOSTICS for web#366 (draft PR, not to merge): block the replay's worker
// while it plays, then count what reached trades.v1.
import { expect, test } from '@playwright/test';

for (const [extra, blockMs] of [
  ['', 0],
  ['', 1500],
  ['&placement=one', 0],
  ['&placement=one', 300],
  ['&placement=one', 1500],
  ['&placement=one', 3000],
] as const) {
  test(`repro366 ${extra || 'own'} block ${blockMs}`, async ({ page }) => {
    test.skip(!process.env['REPRO366'], 'diagnostics only');
    const errors: string[] = [];
    const seen = (t: string): void => {
      if (t.includes('DIAGPUB')) errors.push(t);
    };
    page.on('console', (m) => seen(m.text()));
    page.on('worker', (w) => w.on('console', (m) => seen(m.text())));
    await page.goto(`/isoloop/?size=lite&speed=10&seed=7&for=20000${extra}`);
    await page.waitForFunction(() => 'kernel' in window);
    const head = await page.evaluate(async (ms) => {
      const ins = window.kernel.inspect();
      const replay = () => ins.snapshot().isolates.find((i) => i.id.includes('replay'));
      while (replay()?.state !== 'running') await new Promise((r) => setTimeout(r, 20));
      if (ms > 0) await ins.block(replay()!.id, ms);
      await new Promise((r) => setTimeout(r, 6_000));
      const t = ins.snapshot().bus.metrics?.topics.find((x) => x.topic === 'trades.v1');
      return [t?.head, t?.retained];
    }, blockMs);
    console.log(
      `REPRO366 ${extra || 'own'} block=${blockMs} trades.head=${head[0]} rejected=${errors.at(-1) ?? 'none'}`,
    );
    expect(head[0]).toBeGreaterThan(0);
  });
}
