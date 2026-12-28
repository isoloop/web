// What a page's raw readings come to: the figures of each pass, and whether
// the page's run counts. Pure, so the summary can be made again from the
// recorded files.
import type { Measured, Pass } from './passes.ts';
import type { Change, FeedSample, Snapshot } from './probe.ts';

/** A frame later than this after the one before it is late: one and a half frames at 60 Hz. */
export const LATE_FRAME_MS = 25;
/** Fewer samples than this give no median. */
export const MIN_SAMPLES = 20;
/** Fewer than this give no 95th percentile: it would be the highest value, or the one below it. */
export const MIN_P95_SAMPLES = 60;
/** Fewer samples of a page's memory than this give no sampled peak: a short parse has two, one at each end. */
export const MIN_MEMORY_SAMPLES = 10;

export type Figures = Record<string, number>;

/** Starts the reason a round is left out when the feed and the counting script disagree. */
export const DISAGREE = 'the feed counts';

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

/** The two times of a change from when it was asked for: until the page has it, and until it's painted. */
function changeSpreads(
  name: string,
  xs: readonly (readonly [from: number, change: Change])[],
): Record<string, number | undefined> {
  const until = (of: 'changed' | 'painted'): number[] =>
    xs.flatMap(([from, c]) => (c[of] === undefined ? [] : [c[of] - from]));
  return {
    ...spread(`${name}Changed`, until('changed')),
    ...spread(`${name}Painted`, until('painted')),
  };
}

/** What the counts of page reads by their frames start with: `readFrames:2` to `readFrames:5`. */
export const READ_FRAMES = 'readFrames:';

/**
 * How many page reads took two of the page's own frames or fewer, three, four,
 * and five or more: the frames that began after the jump was due, up to the
 * one that paints the rows.
 */
function readFrames(s: Snapshot): Figures {
  const out: Figures = {};
  for (const n of [2, 3, 4, 5]) out[`${READ_FRAMES}${n}`] = 0;
  for (const { due, painted, replies } of s.jumps) {
    if (painted === undefined || replies === 0) continue;
    const frames = s.frames.filter((at) => at > due && at <= painted).length;
    const key = `${READ_FRAMES}${Math.min(5, Math.max(2, frames))}`;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

/**
 * A recorded page's figures for the summary. Its file keeps the figures it was
 * written with; what the summary asks for on top comes from its raw readings.
 */
export function forSummary(pass: Pass, figures: Figures, raw: Partial<Measured>): Figures {
  const out = { ...figures };
  // Recorded before a change's two times: its "next frame" was stamped at the frame's start.
  if (pass === 'typing' && out['keyPaintedSamples'] === undefined)
    for (const key of Object.keys(out)) if (key.startsWith('keyFrame')) delete out[key];
  const samples = raw.memory?.samples;
  if (out['peakMb'] !== undefined && samples !== undefined) {
    out['memorySamples'] = samples;
    if (samples < MIN_MEMORY_SAMPLES) delete out['peakMb'];
  }
  if (out['readPaintedSamples'] !== undefined && raw.snapshot)
    Object.assign(out, readFrames(raw.snapshot));
  return out;
}

/** From the file input's `change` to `at`. */
const since = (s: Snapshot, at: number | undefined): number | undefined =>
  s.opened === undefined || at === undefined ? undefined : at - s.opened;

function typing(s: Snapshot, sent: readonly number[]): Record<string, number | undefined> {
  const { opened = Infinity, parsed = -Infinity } = s;
  const shown: [number, Change][] = [];
  const frame: number[] = [];
  let unshown = 0;
  for (const [i, key] of s.keys.entries()) {
    const at = sent[i];
    if (at === undefined || at < opened || at > parsed) continue;
    if (key.changed === undefined) unshown += 1;
    else shown.push([at, key]);
    if (key.frame !== undefined) frame.push(key.frame - at);
  }
  return { ...changeSpreads('key', shown), ...spread('keyFrame', frame), unshownKeys: unshown };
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
  const reads = s.jumps
    .filter((j) => j.changed !== undefined && j.replies > 0)
    .map((j) => [j.due, j] as const);
  return {
    frameSamples: gaps.length,
    lateFrameShare: enough
      ? (100 * gaps.filter((g) => g > LATE_FRAME_MS).length) / gaps.length
      : undefined,
    longestFrameMs: enough ? Math.max(...gaps) : undefined,
    ...changeSpreads('read', reads),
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

/** The newest totals sampled before the file was opened, and the last ones. */
function feedEnds(s: Snapshot): [FeedSample | undefined, FeedSample | undefined] {
  const { opened = -Infinity } = s;
  return [s.feed.findLast((f) => f.at < opened), s.feed.at(-1)];
}

/** What the topic's reader had received by then: a subscription's place in the topic, or a watch's values. */
const receivedBy = (f: FeedSample | undefined): number | undefined =>
  f && (f.lags.length > 0 ? f.head - Math.max(...f.lags) : f.watchValues);

/** What each reader received: the bus's own totals, then the messages the script counted. */
function reading(m: Measured, s: Snapshot): Record<string, number | undefined> {
  const [before, after] = feedEnds(s);
  const start = receivedBy(before) ?? 0;
  const end = receivedBy(after);
  return {
    topicRecords: after && after.head - (before?.head ?? 0),
    // A subscription's place jumps over the records it missed; a watch misses none.
    received: end === undefined ? undefined : end - start - (m.messages?.stats.missed ?? 0),
    furthestBehind: s.feed.some((f) => f.lags.length > 0)
      ? Math.max(...s.feed.flatMap((f) => f.lags))
      : undefined,
    readerMessages: m.messages?.stats.messages,
    missed: m.messages?.stats.missed,
    statsShown: s.statsShown,
    messages: m.messages?.total,
  };
}

const lasted = (s: Snapshot, label: string): number | undefined => {
  const a = s.actions.find((x) => x.label === label);
  return a?.end === undefined ? undefined : a.end - a.start;
};

/** The pass's figures from one page; a figure the page couldn't give is left out. */
export function figuresOf(pass: Pass, m: Measured): Figures {
  const s = m.snapshot;
  // A page that stopped has no figures: its half would go in the finished ones' median.
  if (!s || m.stopped || m.failed) return {};
  const all: Record<string, number | undefined> = { parseMs: since(s, s.parsed) };
  if (pass === 'undisturbed')
    Object.assign(all, {
      firstProgressMs: since(s, s.firstProgress),
      firstOutputChangedMs: since(s, s.firstOutputRow?.changed),
      firstOutputPaintedMs: since(s, s.firstOutputRow?.painted),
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
      ...reading(m, s),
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

/** How far past the set share a crash may come, in points: progress reaches the page 10 times a second. */
export const CRASH_SLACK = 10;

/** What's wrong with where the engine was crashed, if anything. */
export function crashProblem(s: Snapshot, crashAt: number): string | undefined {
  const { crash, size } = s;
  if (!crash || size === undefined) return 'the parse ended before the crash';
  const due = size * crashAt;
  const first = s.progress.find((p) => p.bytes >= due);
  if (crash.bytes < due || first?.at !== crash.at)
    return 'the crash didn’t come at the first record past the set share';
  const past = (100 * (crash.bytes - due)) / size;
  if (past > CRASH_SLACK)
    return `the crash came ${past.toFixed(0)} points past the set share: the file is too small`;
  return undefined;
}

/** How many workers the pass itself starts once the file is open: the crashed engine's, or the generator. */
const OWN_WORKERS: Readonly<Partial<Record<Pass, number>>> = { crash: 1, files: 1 };

/**
 * Why a page's run doesn't count, if it doesn't: the browser or the runner
 * failed, or something the pass didn't do happened to it. A page that stopped
 * isn't rejected: that is a result (`settle`, passes.ts).
 */
export function rejections(pass: Pass, m: Measured): string[] {
  const s = m.snapshot;
  if (m.stopped) return [];
  if (m.failed || !s) return [`not measured, at ${m.stage ?? '?'}: ${m.error ?? 'no readings'}`];
  const why = [...s.problems, ...m.errors];
  const restarts = pass === 'crash' && s.crash ? 1 : 0;
  if (pass === 'crash') {
    const wrong = crashProblem(s, m.crashAt ?? NaN);
    if (wrong) why.push(wrong);
  }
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
  if (pass === 'readers') {
    const [before, after] = feedEnds(s);
    if (!before || !after || after.at < (s.parsed ?? Infinity))
      why.push('no totals from the inspection feed on both sides of the parse');
    // The figure is one reader's: a second one on the topic would be counted with it.
    const readers = after ? (after.watches ?? 0) + after.lags.length : 1;
    if (readers !== 1) why.push(`${readers} readers on the topic, not 1`);
    // Two sources for one number: the bus's totals, and the messages the script saw.
    const { received } = reading(m, s);
    const seen = m.messages?.stats.values;
    if (received !== seen)
      why.push(`${DISAGREE} ${received} values and the counting script ${seen}`);
  }
  if (pass === 'files') {
    const keep = s.actions.find((a) => a.label === 'keep');
    if (!keep?.message?.startsWith('Kept')) why.push(`not kept: ${keep?.message ?? 'no answer'}`);
    const made = s.actions.find((a) => a.label === 'generate');
    if (made?.end === undefined || made.message)
      why.push(`not generated: ${made?.message ?? 'no answer'}`);
  }
  return why;
}
