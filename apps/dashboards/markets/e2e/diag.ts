// DIAGNOSTICS for isoloop/isoloop#540 and isoloop/web#366 (draft PR, not to merge).
/* oxlint-disable no-await-in-loop, typescript/no-unsafe-type-assertion -- diagnostics, not to merge */
import type { Page } from '@playwright/test';

type Diag = {
  /** Main-thread lateness of a 50 ms interval, every tick later than 30 ms: [t, lateMs]. */
  main: [number, number][];
  /** Every beat any worker posted to the page: [t, lagMs, busy sum of its members, member count]. */
  beats: [number, number, number, number][];
  /** Long tasks on the main thread, where the engine reports them: [t, ms]. */
  long: [number, number][];
  samples: unknown[];
  events: unknown[];
};

declare global {
  interface Window {
    diag: Diag;
  }
}

/** Before the page loads: the main-thread lag clock, every worker beat, long tasks. */
export async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const d: Diag = { main: [], beats: [], long: [], samples: [], events: [] };
    window.diag = d;
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      const late = now - last - 50;
      if (late > 30) d.main.push([Math.round(now), Math.round(late)]);
      last = now;
    }, 50);
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries())
          d.long.push([Math.round(e.startTime), Math.round(e.duration)]);
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      // no long tasks in this engine
    }
    const W = window.Worker;
    window.Worker = class extends W {
      constructor(url: string | URL, opts?: WorkerOptions) {
        super(url, opts);
        this.addEventListener('message', (e: MessageEvent) => {
          const m: unknown = e.data;
          if (typeof m !== 'object' || m === null || Reflect.get(m, 't') !== 'beat') return;
          const p = Reflect.get(m, 'p') as {
            lagMs: number;
            members?: Record<string, { busyMs?: number }>;
            idle?: { busyMs?: number };
          };
          const ms = p.members ? Object.values(p.members) : p.idle ? [p.idle] : [];
          const busy = ms.reduce((s, x) => s + (x.busyMs ?? 0), 0);
          d.beats.push([
            Math.round(performance.now()),
            Math.round(p.lagMs),
            Math.round(busy),
            ms.length,
          ]);
        });
      }
    };
  });
}

/** After the kernel exists: snapshots every 250 ms and every feed event. */
export async function sample(page: Page): Promise<void> {
  await page.waitForFunction(() => 'kernel' in window);
  await page.evaluate(() => {
    const ins = window.kernel.inspect();
    const d = window.diag;
    ins.on((m) => {
      if (m.t === 'event') d.events.push(m.p);
    });
    const tick = (): void => {
      const s = ins.snapshot();
      const inner = document.querySelector('[data-slot="trades"] .trades .trades-inner');
      const met = s.bus.metrics;
      const tr = met?.topics.find((x) => x.topic === 'trades.v1');
      d.samples.push({
        t: Math.round(performance.now()),
        rows: inner ? Math.round(inner.getBoundingClientRect().height / 22) : -1,
        iso: s.isolates.map((i) => [
          i.id,
          i.state,
          i.pool ?? '',
          Math.round(performance.now() - i.lastBeatAt),
          Math.round(i.lagMs),
          i.restarts,
        ]),
        bus: [s.bus.state, s.bus.restarts],
        head: tr ? [tr.head, tr.retained] : null,
        subs: met?.subscriptions
          .filter((x) => x.topic === 'trades.v1')
          .map((x) => [x.consumer, x.lag, x.credit]),
        rejected: met?.rejected,
      });
      if (d.samples.length < 400) setTimeout(tick, 250);
    };
    tick();
  });
}

/** Every row of the trades table, newest first: exchange side price size. */
export async function allRows(page: Page, total: number): Promise<string[]> {
  const table = page.locator('[data-slot="trades"] .trades');
  const out: string[] = [];
  for (let from = 0; from < total; from += 6) {
    const to = Math.min(total, from + 6);
    await table.evaluate((el, top) => {
      el.scrollTop = top;
    }, from * 22);
    let got: string[] = [];
    for (let i = 0; i < 20; i++) {
      got = await table.evaluate(
        (el, [a, b]) =>
          [...el.querySelectorAll<HTMLElement>('.trade')]
            .map((r) => ({ row: Number(r.dataset['row']), r }))
            .filter((x) => x.row >= (a ?? 0) && x.row < (b ?? 0))
            .toSorted((x, y) => x.row - y.row)
            .map((x) => `${x.row} ${[...x.r.children].map((c) => c.textContent).join(' ')}`),
        [from, to],
      );
      if (got.length === to - from) break;
      await page.waitForTimeout(100);
    }
    out.push(...got);
  }
  return out;
}

/** The collected data, with a summary: worker blocks against the main thread's lag over the same span. */
export async function collect(page: Page): Promise<{ data: Diag; summary: unknown }> {
  const data = await page.evaluate(() => window.diag);
  // A beat with lagMs > 300 ends a block of lagMs that ended at its arrival.
  const blocks = data.beats
    .filter(([, lag]) => lag > 300)
    .map(([t, lag, busy, n]) => {
      const from = t - lag;
      const mainLate = data.main
        .filter(([mt]) => mt >= from && mt <= t)
        .reduce((s, [, l]) => s + l, 0);
      const mainMax = Math.max(
        0,
        ...data.main.filter(([mt]) => mt >= from && mt <= t).map(([, l]) => l),
      );
      return { at: t, lag, busy, members: n, mainLate, mainMax };
    });
  const last = data.samples.at(-1) as
    | { head?: unknown; subs?: unknown; rejected?: unknown }
    | undefined;
  return {
    data,
    summary: {
      blocks,
      mainMaxLate: Math.max(0, ...data.main.map(([, l]) => l)),
      mainLateTotal: data.main.reduce((s, [, l]) => s + l, 0),
      longTasks: data.long.length,
      restarts: data.events.filter((e) =>
        /crash|restart|kill/.test(String(Reflect.get(e as object, 'event'))),
      ),
      head: last?.head,
      subs: last?.subs,
      rejected: last?.rejected,
    },
  };
}
