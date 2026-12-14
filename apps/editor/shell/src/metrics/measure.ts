// What the metrics strip measures on the main thread, the same code in every
// build (decision 94), after the dashboards' strip
// (apps/dashboards/markets/src/metrics/main-thread.ts): the frame rate, the
// longest gap between two frames, and the median time from an input to the
// frame after it. No Isoloop code, so the native builds carry it too.

/** How far back the longest frame gap and the input latency look. */
export const WINDOW_MS = 10_000;

export type MainThread = {
  /** Frames in the last second. */
  fps: number;
  /** The longest gap between two frames in the last 10 s, ms; 0 before two frames. */
  frameGapMs: number;
  /** Median time from an input to the next frame over the last 10 s, ms; `null` before any input. */
  inputMedianMs: number | null;
};

/** The middle value, the upper of the two for an even count; `null` for none. */
export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = xs.toSorted((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? null;
}

/** The longest gap between two neighbouring frame times, in order; 0 for fewer than two. */
export function longestGap(times: readonly number[]): number {
  let longest = 0;
  for (let i = 1; i < times.length; i += 1) {
    const gap = (times[i] ?? 0) - (times[i - 1] ?? 0);
    if (gap > longest) longest = gap;
  }
  return longest;
}

/** How many of `times`, in order, are in the second before `now`. */
export function inLastSecond(times: readonly number[], now: number): number {
  let n = 0;
  for (let i = times.length - 1; i >= 0 && (times[i] ?? 0) > now - 1_000; i -= 1) n += 1;
  return n;
}

let shared: (() => MainThread) | undefined;

/** The page's one set of main-thread measurements, started on first use. */
export function mainThread(): () => MainThread {
  shared ??= start();
  return shared;
}

function start(): () => MainThread {
  // Frame times over the window: the frame rate reads the last second of them.
  const frames: number[] = [];
  const frame = (t: number): void => {
    frames.push(t);
    while ((frames[0] ?? t) < t - WINDOW_MS) frames.shift();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Input latency: from the event to the frame after it.
  const inputs: { at: number; ms: number }[] = [];
  const onInput = (e: Event): void => {
    const t0 = e.timeStamp;
    requestAnimationFrame(() => {
      setTimeout(() => inputs.push({ at: performance.now(), ms: performance.now() - t0 }), 0);
    });
  };
  for (const type of ['pointerdown', 'keydown', 'input'])
    addEventListener(type, onInput, { capture: true, passive: true });

  return () => {
    const now = performance.now();
    while ((inputs[0]?.at ?? now) < now - WINDOW_MS) inputs.shift();
    return {
      fps: inLastSecond(frames, now),
      frameGapMs: longestGap(frames),
      inputMedianMs: median(inputs.map((i) => i.ms)),
    };
  };
}
