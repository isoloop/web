// What a page's raw readings come to: the figures of each pass, and whether
// the page's run counts. Pure, so the summary can be made again from the
// recorded files.
import type { Measured, Pass } from './passes.ts';
import type { Snapshot } from './probe.ts';

/** A frame later than this after the one before it is late: one and a half frames at 60 Hz. */
export const LATE_FRAME_MS = 25;
/** Fewer samples than this give no median. */
export const MIN_SAMPLES = 20;
/** Fewer than this give no 95th percentile: it would be the highest value, or the one below it. */
export const MIN_P95_SAMPLES = 60;

export type Figures = Record<string, number>;

/** What the `readers` pass's figures by message type start with. */
export const MESSAGE = 'message:';

export function quantile(xs: readonly number[], q: number): number | undefined {
  const sorted = xs.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}

/** The middle value; the mean of the two middle ones for an even count. */
export function median(xs: readonly number[]): number | undefined {
  const sorted = xs.toSorted((a, b) => a - b);
  const hi = sorted[Math.floor(sorted.length / 2)];
  const lo = sorted[Math.floor((sorted.length - 1) / 2)];
  return hi === undefined || lo === undefined ? undefined : (hi + lo) / 2;
}

/** `name` with its count, and its median, 95th percentile and highest value, each when there are enough. */
function spread(name: string, xs: readonly number[]): Record<string, number | undefined> {
  const enough = xs.length >= MIN_SAMPLES;
  return {
    [`${name}Samples`]: xs.length,
    [`${name}P50Ms`]: enough ? quantile(xs, 0.5) : undefined,
    [`${name}P95Ms`]: xs.length >= MIN_P95_SAMPLES ? quantile(xs, 0.95) : undefined,
    [`${name}MaxMs`]: enough ? Math.max(...xs) : undefined,
  };
}

/** From the file input's `change` to `at`. */
const since = (s: Snapshot, at: number | undefined): number | undefined =>
  s.opened === undefined || at === undefined ? undefined : at - s.opened;

function typing(s: Snapshot, sent: readonly number[]): Record<string, number | undefined> {
  const { opened = Infinity, parsed = -Infinity } = s;
  const echo: number[] = [];
  const frame: number[] = [];
  let unshown = 0;
  for (const [i, key] of s.keys.entries()) {
    const at = sent[i];
    if (at === undefined || at < opened || at > parsed) continue;
    if (key.echo === undefined) unshown += 1;
    else echo.push(key.echo - at);
    if (key.frame !== undefined) frame.push(key.frame - at);
  }
  return { ...spread('echo', echo), ...spread('keyFrame', frame), unshownKeys: unshown };
}

function scrolling(s: Snapshot): Record<string, number | undefined> {
  const gaps: number[] = [];
  for (const [i, at] of s.frames.entries()) {
    const next = s.frames[i + 1];
    if (next !== undefined && s.scrolls.some(([from, to]) => at >= from && at <= to))
      gaps.push(next - at);
  }
  const enough = gaps.length >= MIN_SAMPLES;
  // A jump back to rows the viewer had kept asked the engine for nothing.
  const reads = s.jumps.flatMap((j) =>
    j.filled === undefined || j.replies === 0 ? [] : [j.filled - j.due],
  );
  return {
    frameSamples: gaps.length,
    lateFrameShare: enough
      ? (100 * gaps.filter((g) => g > LATE_FRAME_MS).length) / gaps.length
      : undefined,
    longestFrameMs: enough ? Math.max(...gaps) : undefined,
    ...spread('read', reads),
  };
}

function crashing(s: Snapshot): Record<string, number | undefined> {
  const { crash, size } = s;
  const restart = s.restarts[0];
  if (!crash || size === undefined || restart === undefined) return {};
  // A record sent before the crash can still arrive after it: only records
  // after the page counted the restart are the new engine's.
  const after = s.progress.filter((p) => p.at > restart);
  // The engine counts from 0 on each open, so its last value before a fall is one open's whole count (decision 50).
  let again = 0;
  for (const [i, p] of s.progress.entries()) {
    const next = s.progress[i + 1];
    if (!next || next.again < p.again) again += p.again;
  }
  return {
    crashShare: (100 * crash.bytes) / size,
    restartMs: after[0] && after[0].at - crash.at,
    caughtUpMs: (after.find((p) => p.bytes > crash.bytes)?.at ?? NaN) - crash.at,
    againMiB: again / 2 ** 20,
  };
}

const lasted = (s: Snapshot, label: string): number | undefined => {
  const a = s.actions.find((x) => x.label === label);
  return a?.end === undefined ? undefined : a.end - a.start;
};

/** The pass's figures from one page; a figure the page couldn't give is left out. */
export function figuresOf(pass: Pass, m: Measured): Figures {
  const s = m.snapshot;
  if (!s) return {};
  const all: Record<string, number | undefined> = { parseMs: since(s, s.parsed) };
  if (pass === 'undisturbed')
    Object.assign(all, {
      firstProgressMs: since(s, s.firstProgress),
      firstOutputMs: since(s, s.firstOutputRow),
      mainCpuS: m.cpu?.mainThread,
      rendererCpuS: m.cpu?.renderer,
      browserCpuS: m.cpu?.browser,
      otherCpuS: m.cpu?.other,
      startMb: m.memory?.startMb ?? undefined,
      peakMb: m.memory?.peakMb ?? undefined,
      hwmMb: m.memory?.hwmMb ?? undefined,
    });
  if (pass === 'typing') Object.assign(all, typing(s, m.sent ?? []));
  if (pass === 'scroll') Object.assign(all, scrolling(s));
  if (pass === 'crash') Object.assign(all, crashing(s));
  if (pass === 'readers')
    Object.assign(all, {
      statsShown: s.statsShown,
      progressShown: s.progress.length,
      messages: m.messages?.total,
      ...Object.fromEntries(
        Object.entries(m.messages?.byType ?? {}).map(([type, n]) => [`${MESSAGE}${type}`, n]),
      ),
    });
  if (pass === 'files')
    Object.assign(all, { keepMs: lasted(s, 'keep'), generateMs: lasted(s, 'generate') });
  const out: Figures = {};
  for (const [k, v] of Object.entries(all))
    if (v !== undefined && Number.isFinite(v)) out[k] = Math.round(v * 100) / 100;
  return out;
}

/** How many workers the pass itself starts once the file is open: the crashed engine's, or the generator. */
const OWN_WORKERS: Readonly<Partial<Record<Pass, number>>> = { crash: 1, files: 1 };

/**
 * Why a page's run doesn't count, if it doesn't: something the pass didn't do
 * happened to it. A page that stopped isn't rejected: that is a result.
 */
export function rejections(pass: Pass, m: Measured): string[] {
  const s = m.snapshot;
  if (m.stopped || !s) return [];
  const why = [...s.problems, ...m.errors];
  const restarts = pass === 'crash' && s.crash ? 1 : 0;
  if (pass === 'crash' && !s.crash) why.push('the parse ended before the crash');
  if (s.restarts.length !== restarts)
    why.push(`${s.restarts.length} engine restarts, not ${restarts}`);
  const late = m.lateWorkers?.length ?? 0;
  const own = pass === 'crash' && !s.crash ? 0 : (OWN_WORKERS[pass] ?? 0);
  if (late > own) why.push(`${late} workers started after the file was opened, not ${own}`);
  if (s.opened === undefined || s.parsed === undefined) why.push('the parse never ended');
  if (pass === 'typing' && Math.abs((m.sent?.length ?? 0) - s.keys.length) > 0)
    why.push(`${m.sent?.length ?? 0} keys sent, ${s.keys.length} heard`);
  if (pass === 'readers' && m.messages && m.messages.threads !== m.messages.of)
    why.push(`messages counted in ${m.messages.threads} threads of ${m.messages.of}`);
  if (pass === 'files') {
    const keep = s.actions.find((a) => a.label === 'keep');
    if (!keep?.message?.startsWith('Kept')) why.push(`not kept: ${keep?.message ?? 'no answer'}`);
    const made = s.actions.find((a) => a.label === 'generate');
    if (made?.end === undefined || made.message)
      why.push(`not generated: ${made?.message ?? 'no answer'}`);
  }
  return why;
}
