// When the native + worker build starts a new engine worker (decision 97):
// the kernel's default supervisor rule, copied whole, so both builds stop on
// the same crashes. A crash is counted two ways, as the kernel counts it
// (isoloop docs/guide/supervision.md, rule `sup.short-runs`):
//
// - against the restarts in the last WITHIN_MS;
// - against the crashes in a row after runs shorter than HEALTHY_AFTER_MS,
//   from the worker's `started` to the crash. A worker that never started
//   had no run; a run of HEALTHY_AFTER_MS or longer starts a new count.
//
// Past MAX_RESTARTS on either count, the engine stays down. Otherwise the
// new worker starts after INITIAL_MS × 2ⁿ, at most MAX_MS, where n is the
// larger count before this crash: 250 ms, 500 ms, then 1 s.

/** The kernel's defaults (`@isoloop/host`'s supervisor). */
export const MAX_RESTARTS = 3;
export const WITHIN_MS = 60_000;
export const HEALTHY_AFTER_MS = 60_000;
export const INITIAL_MS = 250;
export const FACTOR = 2;
export const MAX_MS = 4_000;

export interface Restarts {
  /**
   * Counts a crash.
   * @param ranMs How long the worker ran, from its `started`; undefined if it never started.
   * @returns How long to wait before the new worker, or undefined when the engine stays down.
   */
  crashed(ranMs: number | undefined): number | undefined;
}

/** @param now The clock, in ms. */
export function restartRule(now: () => number = () => performance.now()): Restarts {
  /** When each restart in the window was decided. */
  let window: number[] = [];
  /** Crashes in a row after short runs. */
  let short = 0;
  return {
    crashed(ranMs) {
      const at = now();
      window = window.filter((t) => at - t < WITHIN_MS);
      short = (ranMs ?? 0) >= HEALTHY_AFTER_MS ? 1 : short + 1;
      if (window.length >= MAX_RESTARTS || short > MAX_RESTARTS) return undefined;
      const n = Math.max(window.length, short - 1);
      window.push(at);
      return Math.min(MAX_MS, INITIAL_MS * FACTOR ** n);
    },
  };
}
