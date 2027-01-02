import type { Progress } from 'editor-contracts';
import { describe, expect, it } from 'vitest';
import { LAST_ROWS, MAX_SCROLL_PX, ROW_PX, VIEW_PX } from './geometry.ts';
import {
  followOutput,
  HALF_LINES,
  HALF_PX,
  isLost,
  isPartial,
  NO_OUTPUT,
  outputHeight,
  outputTopLine,
  pagesAfter,
  type OutputLines,
} from './output-lines.ts';
import { createPages, hearDown, RETRY_MS, type PageAsk, type PageReply } from './pages.ts';

const SIZE = 200_000_000;
const ROOM = MAX_SCROLL_PX - VIEW_PX;

/** A progress record of file `id` under plan `planId`, its output at `outputBytes` and `outputLines`. */
const record = (
  outputBytes: number,
  outputLines: number,
  opts: {
    id?: string;
    planId?: string | undefined;
    size?: number;
    blocked?: 'failed' | 'engine_down';
    aggregate?: true;
  } = {},
): Progress => ({
  id: opts.id ?? 'f',
  size: opts.size ?? SIZE,
  // A plan's id, `p` unless one is given; none when `planId` is given as undefined.
  ...('planId' in opts
    ? opts.planId === undefined
      ? {}
      : { planId: opts.planId }
    : { planId: 'p' }),
  bytes: opts.size ?? SIZE,
  lines: 1_000_000,
  outputBytes,
  outputLines,
  ms: 0,
  reparsedBytes: 0,
  ...(opts.blocked === undefined ? {} : { blocked: opts.blocked }),
  ...(opts.aggregate === undefined ? {} : { aggregate: opts.aggregate }),
});

/** Feeds records in order. */
const feed = (
  pairs: readonly (readonly [bytes: number, lines: number])[],
  from: OutputLines = NO_OUTPUT,
  opts?: Parameters<typeof record>[2],
): OutputLines => pairs.reduce((had, [b, n]) => followOutput(had, record(b, n, opts)).output, from);

/** An output of `total` lines made evenly from the file, in `steps` records. */
const even = (total: number, steps: number): [number, number][] =>
  Array.from({ length: steps }, (_, i) => {
    const share = (i + 1) / steps;
    return [Math.round(SIZE * share), Math.round(total * share)];
  });

describe("the output's scroll range (decision 88)", () => {
  it("is the output's own height up to 200,000 lines, growing as lines arrive", () => {
    let had = NO_OUTPUT;
    expect(outputHeight(had)).toBe(0);
    for (const [b, n] of [
      [1_000, 10],
      [50_000_000, 100_000],
      [90_000_000, HALF_LINES],
    ] as const) {
      had = followOutput(had, record(b, n)).output;
      // A row more than the lines, so the last shows above a horizontal scrollbar.
      expect(outputHeight(had)).toBe((n + 1) * ROW_PX);
      expect(had.marks).toBeUndefined();
    }
    // An offset there is a line.
    expect(outputTopLine(had, 0)).toBe(0);
    expect(outputTopLine(had, 20 * 1_234 + 5)).toBeCloseTo(1_234.25, 9);
  });

  it('is set once to the full range when the output passes 200,000 lines, and never changes after', () => {
    let had = feed([[90_000_000, 180_000]]);
    had = followOutput(had, record(110_000_000, 220_000)).output;
    expect(outputHeight(had)).toBe(MAX_SCROLL_PX);
    // The anchor is where line 200,000 is made, between the two records.
    expect(had.marks?.[0]).toEqual({ bytes: 100_000_000, lines: HALF_LINES, top: HALF_LINES });
    for (const [b, n] of [
      [150_000_000, 300_000],
      [SIZE, 2_000_000],
    ] as const) {
      had = followOutput(had, record(b, n)).output;
      expect(outputHeight(had)).toBe(MAX_SCROLL_PX);
    }
    // The second half starts where the first ends.
    expect(outputTopLine(had, HALF_PX - ROW_PX)).toBe(HALF_LINES - 1);
    expect(outputTopLine(had, HALF_PX)).toBe(HALF_LINES);
    // And its end shows the last screen once the output is whole.
    expect(had.done).toBe(true);
    expect(outputTopLine(had, ROOM)).toBe(2_000_000 - LAST_ROWS);
    expect(outputTopLine(had, ROOM - 0.4)).toBe(2_000_000 - LAST_ROWS);
  });

  it('keeps the line an offset shows as the output grows past 200,000 lines', () => {
    // Output thin at first, then dense, then thin again.
    const steps: [number, number][] = [
      [10_000_000, 20_000],
      [40_000_000, 120_000],
      [60_000_000, 199_999],
      [61_000_000, 260_000],
      [80_000_000, 700_000],
      [81_000_000, 700_100],
      [120_000_000, 900_000],
      [170_000_000, 950_000],
      [SIZE, 1_200_000],
    ];
    const offsets = [0, 1, 123_456, HALF_PX - 1, HALF_PX, HALF_PX + 1, 5_000_000, 7_000_000, ROOM];
    let had = NO_OUTPUT;
    /** The line each offset showed once the output under it was made. */
    const fixed = new Map<number, number>();
    for (const [b, n] of steps) {
      had = followOutput(had, record(b, n)).output;
      for (const offset of offsets) {
        const line = outputTopLine(had, offset);
        const was = fixed.get(offset);
        if (was !== undefined) expect(line, `offset ${offset}`).toBeCloseTo(was, 6);
        // Made: in the first half, a line there is; in the second, under the last mark.
        const lastMark = had.marks?.at(-1);
        const made =
          offset < HALF_PX
            ? line < had.count
            : lastMark !== undefined &&
              (had.marks?.[0]?.bytes ?? 0) +
                ((Math.min(offset, ROOM) - HALF_PX) / (ROOM - HALF_PX)) *
                  (SIZE - (had.marks?.[0]?.bytes ?? 0)) <=
                lastMark.bytes;
        if (made && was === undefined && !had.done) fixed.set(offset, line);
      }
    }
    // Most offsets were fixed before the output was whole, and kept their line.
    expect(fixed.size).toBeGreaterThanOrEqual(6);
  });

  it('leaves the view where it was when a restarted engine builds its output again', () => {
    const had = feed(even(1_000_000, 10).slice(0, 5));
    const offsets = [0, 3_000_000, HALF_PX + 100_000, 5_000_000];
    const before = offsets.map((o) => outputTopLine(had, o));
    // Its output starts again from 0, under the same file and plan.
    let again = had;
    for (const [b, n] of [
      [0, 0],
      [10_000_000, 50_000],
      [60_000_000, 300_000],
    ] as const) {
      const next = followOutput(again, record(b, n));
      expect(next.drop).toBe(false);
      again = next.output;
    }
    expect(again).toBe(had);
    expect(offsets.map((o) => outputTopLine(again, o))).toEqual(before);
  });

  it('reaches every output line past 200,000 for a plan changed after the parse', () => {
    // The first plan's output, made from the whole file.
    const first = feed(even(300_000, 20));
    expect(first.done).toBe(true);
    // A new plan, set after the parse: the engine makes its output again from
    // byte 0, much faster than the parse, so a few records cover the file.
    // Sparse for the first 60% of the bytes, then dense.
    const steps: [number, number][] = [
      [0, 0],
      [40_000_000, 30_000],
      [120_000_000, 150_000],
      [140_000_000, 600_000],
      [175_000_000, 1_100_000],
      [SIZE, 1_400_000],
    ];
    let had = first;
    let dropped = false;
    for (const [b, n] of steps) {
      const next = followOutput(had, record(b, n, { planId: 'q' }));
      dropped ||= next.drop;
      had = next.output;
    }
    expect(dropped).toBe(true);
    expect(had.planId).toBe('q');
    expect(had.count).toBe(1_400_000);
    expect(outputHeight(had)).toBe(MAX_SCROLL_PX);
    // A pixel at a time down the whole range: the top line never goes back
    // and never moves more than a screen, so every line shows on some screen.
    let last = outputTopLine(had, 0);
    let worst = 0;
    let back = 0;
    for (let px = 1; px <= ROOM; px += 1) {
      const line = Math.floor(outputTopLine(had, px));
      if (line < last) back += 1;
      worst = Math.max(worst, line - last);
      last = line;
    }
    expect(back).toBe(0);
    expect(worst).toBeLessThanOrEqual(LAST_ROWS);
    // The end shows the last screen, the last line in it.
    expect(last).toBe(1_400_000 - LAST_ROWS);
  }, 60_000);
});

describe('what the viewer does with its pages after a record', () => {
  it('asks one page for a new output with no lines, as after an editor restart over the cap', () => {
    // An editor that restarts after the engine dropped the output: its first
    // record names the output, with no lines, at a byte well past 0.
    const first = followOutput(NO_OUTPUT, record(120_000_000, 0));
    expect(pagesAfter(first)).toEqual({ pages: 'reset', probe: true });
    // A new output with lines asks for its view in the usual way.
    expect(pagesAfter(followOutput(NO_OUTPUT, record(1_000, 10)))).toEqual({
      pages: 'reset',
      probe: false,
    });
  });

  it('asks one page when the output is whole with no lines', () => {
    const had = followOutput(NO_OUTPUT, record(1_000, 0)).output;
    const whole = followOutput(had, record(SIZE, 0));
    expect(pagesAfter(whole)).toEqual({ pages: 'refresh', probe: true });
  });

  it('keeps its pages, and asks nothing, while records only add lines', () => {
    const had = feed([[1_000, 10]]);
    expect(pagesAfter(followOutput(had, record(2_000, 20)))).toEqual({
      pages: 'keep',
      probe: false,
    });
  });
});

describe('the output viewer once the engine is down for good (isoloop/web#526)', () => {
  const down = { blocked: 'engine_down' as const };
  const count = { aggregate: true as const };
  const nothingAsked = { pages: 'keep', probe: false };

  it('hides a partial count, also in an editor that starts after, and asks the engine nothing', () => {
    const last = record(1_000, 1, { ...count, ...down });
    const next = followOutput(feed([[1_000, 1]], NO_OUTPUT, count), last);
    expect(isPartial(next.output)).toBe(true);
    expect(pagesAfter(next)).toEqual(nothingAsked);
    const fresh = followOutput(NO_OUTPUT, last);
    expect(isPartial(fresh.output)).toBe(true);
    expect(pagesAfter(fresh)).toEqual({ pages: 'reset', probe: false });
  });

  it('keeps a whole count, and a plain query’s lines', () => {
    const whole = feed([[SIZE, 1]], NO_OUTPUT, count);
    const kept = followOutput(whole, record(SIZE, 1, { ...count, ...down }));
    expect(kept.output.done).toBe(true);
    expect(isPartial(kept.output)).toBe(false);
    expect(pagesAfter(kept)).toEqual(nothingAsked);
    const plain = followOutput(feed([[1_000, 10]]), record(1_000, 10, down));
    expect(isPartial(plain.output)).toBe(false);
    expect(pagesAfter(plain)).toEqual(nothingAsked);
  });

  it('hides a whole count the last engine was making again, and keeps it when none had started', () => {
    const whole = feed([[SIZE, 1]], NO_OUTPUT, count);
    const again = followOutput(whole, record(1_000, 1, { ...count, ...down }));
    expect(isPartial(again.output)).toBe(true);
    // The page repeats the whole count's own record then: the restarted engine named no file yet.
    const kept = followOutput(whole, record(SIZE, 1, { ...count, ...down }));
    expect(isPartial(kept.output)).toBe(false);
  });

  // A watch gives only the newest record, so the page's can be the first to say so.
  it('never drops lines to ask again when its record is the first to say the output is whole', () => {
    const plain = followOutput(feed([[1_000, 10]]), record(SIZE, 40, down));
    expect(plain.output).toMatchObject({ done: true, count: 40 });
    expect(pagesAfter(plain)).toEqual(nothingAsked);
    // The count in view is from before the end, and no whole one will come.
    const counted = followOutput(
      feed([[1_000, 1]], NO_OUTPUT, count),
      record(SIZE, 1, { ...count, ...down }),
    );
    expect(isPartial(counted.output)).toBe(true);
    expect(pagesAfter(counted)).toEqual(nothingAsked);
  });

  it('goes on if an engine parses again', () => {
    const had = followOutput(
      feed([[1_000, 1]], NO_OUTPUT, count),
      record(1_000, 1, { ...count, ...down }),
    ).output;
    expect(followOutput(had, record(500, 1, count))).toMatchObject({
      turned: 'resumed',
      refresh: true,
    });
  });
});

describe('the output viewer after a stop (isoloop/web#508)', () => {
  const stop = { blocked: 'failed' as const };

  it('asks one page and keeps its lines when a record says the parse stopped', () => {
    const had = feed([[1_000, 1]]);
    // The stop repeats the last record's numbers.
    const next = followOutput(had, record(1_000, 1, stop));
    expect(next).toMatchObject({ turned: 'stopped', drop: false, refresh: false });
    expect(pagesAfter(next)).toEqual({ pages: 'keep', probe: true });
    // Said once.
    const again = followOutput(next.output, record(1_000, 1, stop));
    expect(again.turned).toBeUndefined();
    expect(pagesAfter(again)).toEqual({ pages: 'keep', probe: false });
  });

  it('asks when the first record it sees is the stop, and when the output was whole', () => {
    const first = followOutput(NO_OUTPUT, record(1_000, 1, stop));
    expect(pagesAfter(first)).toEqual({ pages: 'reset', probe: true });
    // The record of a crash can still name the plan before, whose output was whole.
    const whole = feed([[SIZE, 10]]);
    expect(pagesAfter(followOutput(whole, record(SIZE, 10, stop)))).toEqual({
      pages: 'keep',
      probe: true,
    });
  });

  it('says when a restarted engine parses again, or another file opens', () => {
    const had = followOutput(NO_OUTPUT, record(1_000, 1, stop)).output;
    const next = followOutput(had, record(10, 1));
    expect(next).toMatchObject({ turned: 'resumed', drop: false });
    expect(followOutput(next.output, record(20, 1)).turned).toBeUndefined();
    const other = followOutput(had, record(0, 0, { id: 'g' }));
    expect(other).toMatchObject({ drop: true, output: { stopped: false } });
  });

  const count = { aggregate: true as const };
  /** A stop under the count, before its engine's first slice. */
  const early = record(0, 0, { ...count, ...stop });

  it('has a partial count to hide after a stop, whatever the stop’s record has made', () => {
    const had = feed([[1_000, 1]], NO_OUTPUT, count);
    // Nothing changes while the count runs.
    expect(isPartial(had)).toBe(false);
    // The engine that counted stopped, before the next plan's first slice or partway.
    expect(isPartial(followOutput(had, record(1_000, 1, { ...count, ...stop })).output)).toBe(true);
    // One that restarted stopped before its first slice.
    const next = followOutput(had, early);
    expect(next.drop).toBe(false);
    expect(isPartial(next.output)).toBe(true);
    // An editor that starts after the stop, its first record.
    const fresh = followOutput(NO_OUTPUT, record(1_000, 1, { ...count, ...stop }));
    expect(isPartial(fresh.output)).toBe(true);
  });

  it('hides no plain lines, no count that was whole, and no output with no lines', () => {
    const plain = feed([[1_000, 10]]);
    expect(isPartial(followOutput(plain, record(1_000, 10, stop)).output)).toBe(false);
    expect(isPartial(followOutput(plain, record(0, 0, stop)).output)).toBe(false);
    const whole = feed([[SIZE, 1]], NO_OUTPUT, count);
    expect(isPartial(followOutput(whole, record(SIZE, 1, { ...count, ...stop })).output)).toBe(
      false,
    );
    expect(isPartial(followOutput(whole, early).output)).toBe(false);
    // No count to hide: "0 lines", as for any plan that stopped before its first slice.
    expect(isPartial(followOutput(NO_OUTPUT, early).output)).toBe(false);
  });

  it('hides a whole count that was being counted again at the stop, with or without the state before it', () => {
    const whole = feed([[SIZE, 1]], NO_OUTPUT, count);
    const stopRecord = record(1_000, 1, { ...count, ...stop });
    const both = followOutput(followOutput(whole, record(1_000, 1, count)).output, stopRecord);
    const stopOnly = followOutput(whole, stopRecord);
    for (const next of [both, stopOnly]) {
      expect(next).toMatchObject({ turned: 'stopped', drop: false, output: { done: false } });
      expect(isPartial(next.output)).toBe(true);
    }
    // Nothing made since the whole count, or the whole count's own stop: it stays.
    expect(isPartial(followOutput(whole, early).output)).toBe(false);
    expect(isPartial(followOutput(whole, record(SIZE, 1, { ...count, ...stop })).output)).toBe(
      false,
    );
  });

  it('starts again for another file or plan after a partial count was hidden', () => {
    const had = followOutput(feed([[1_000, 1]], NO_OUTPUT, count), early).output;
    for (const opts of [{ id: 'g', ...count }, { planId: 'q' }]) {
      const next = followOutput(had, record(0, 0, { ...opts, ...stop }));
      expect(next).toMatchObject({ drop: true, turned: 'stopped', output: { count: 0 } });
      expect(isPartial(next.output)).toBe(false);
    }
  });

  it('asks for a hidden count’s lines again once an engine counts again, and at its end', () => {
    const had = followOutput(feed([[1_000, 1]], NO_OUTPUT, count), early).output;
    const next = followOutput(had, record(500, 1, count));
    expect(next).toMatchObject({ turned: 'resumed', refresh: true, output: { done: false } });
    expect(isPartial(next.output)).toBe(false);
    expect(followOutput(next.output, record(700, 1, count)).refresh).toBe(false);
    expect(followOutput(next.output, record(SIZE, 1, count))).toMatchObject({
      refresh: true,
      output: { done: true },
    });
  });

  it('has a partial count again while an engine counts again after a count that was whole', () => {
    const whole = feed([[SIZE, 1]], NO_OUTPUT, count);
    const again = followOutput(whole, record(1_000, 1, count));
    // The lines in view stay until the count is whole again, and are asked again then.
    expect(again).toMatchObject({ refresh: false, drop: false, output: { done: false } });
    expect(followOutput(again.output, record(SIZE, 1, count))).toMatchObject({
      refresh: true,
      output: { done: true },
    });
    expect(isPartial(followOutput(again.output, early).output)).toBe(true);
    // A plain output's lines don't change, so it stays whole.
    expect(followOutput(feed([[SIZE, 10]]), record(1_000, 5)).output.done).toBe(true);
  });
});

describe('the end of the range once the output is whole', () => {
  it('shows the last screen even where the last pair is short of the file’s end', () => {
    // Over the cap the line count drops to 0, so the record at the end isn't
    // a pair: past the last pair the line would run on at the rate so far.
    let had = feed([
      [100_000_000, 250_000],
      [150_000_000, 400_000],
    ]);
    const open = outputTopLine(had, ROOM);
    expect(open).toBeGreaterThan(400_000);
    had = followOutput(had, record(SIZE, 0)).output;
    expect(had.done).toBe(true);
    expect(had.marks?.at(-1)?.bytes).toBe(150_000_000);
    expect(outputTopLine(had, ROOM)).toBe(400_000 - LAST_ROWS);
    // Short of the end, where the line is below the clamp, it isn't moved.
    expect(outputTopLine(had, HALF_PX + 10)).toBeLessThan(400_000 - LAST_ROWS);
  });
});

describe('followOutput', () => {
  it('changes nothing for a record with no file id, or none at all', () => {
    const had = feed([[1_000, 10]]);
    expect(followOutput(had, undefined)).toEqual({ output: had, drop: false, refresh: false });
    const { id: _id, ...noId } = record(5_000, 50);
    expect(followOutput(had, noId)).toEqual({ output: had, drop: false, refresh: false });
  });

  it('starts again for a new plan, and ignores late records of the plan before', () => {
    const had = feed(even(100_000, 4));
    const next = followOutput(had, record(1_000, 3, { planId: 'q' }));
    expect(next.drop).toBe(true);
    expect(next.output).toMatchObject({ planId: 'q', count: 3, done: false });
    // A late record of plan p, which the engine sent before it took q.
    expect(followOutput(next.output, record(SIZE, 100_000))).toEqual({
      output: next.output,
      drop: false,
      refresh: false,
    });
  });

  it('takes records with no plan before one is published, and ignores them after', () => {
    const none = feed([[1_000, 10]], NO_OUTPUT, { planId: undefined });
    expect(none.planId).toBe('');
    const planned = followOutput(none, record(500, 2)).output;
    expect(planned.planId).toBe('p');
    expect(followOutput(planned, record(2_000, 20, { planId: undefined })).output).toBe(planned);
  });

  it('starts again for a new file under the same plan', () => {
    const had = feed(even(100_000, 4));
    const next = followOutput(had, record(10, 1, { id: 'g', size: 1_000 }));
    expect(next.drop).toBe(true);
    expect(next.output).toMatchObject({ id: 'g', planId: 'p', count: 1, size: 1_000 });
  });

  it('asks for the lines again once the output is whole, and when it drops at the memory cap', () => {
    const had = feed([[100_000_000, 1_000]]);
    expect(followOutput(had, record(150_000_000, 1_500)).refresh).toBe(false);
    // Whole: an aggregate's counts are final now.
    const count = { aggregate: true as const };
    const counted = followOutput(
      feed([[100_000_000, 1_000]], NO_OUTPUT, count),
      record(SIZE, 2_000, count),
    );
    expect(counted).toMatchObject({ refresh: true, output: { done: true } });
    expect(counted.renew).toBeUndefined();
    expect(pagesAfter(counted).pages).toBe('refresh');
    // A plain query's lines stay until they have come again.
    const whole = followOutput(had, record(SIZE, 2_000));
    expect(whole).toMatchObject({ refresh: false, renew: true, output: { done: true } });
    expect(pagesAfter(whole)).toEqual({ pages: 'renew', probe: false });
    const after = followOutput(whole.output, record(SIZE, 2_000));
    expect(after.refresh).toBe(false);
    expect(after.renew).toBeUndefined();
    // Whole with fewer lines than before, or none, or only heard from an engine that's down.
    expect(pagesAfter(followOutput(had, record(SIZE, 900))).pages).toBe('refresh');
    expect(pagesAfter(followOutput(feed([[1_000, 0]]), record(SIZE, 0)))).toEqual({
      pages: 'refresh',
      probe: true,
    });
    expect(
      pagesAfter(followOutput(had, record(SIZE, 2_000, { blocked: 'engine_down' }))).pages,
    ).toBe('keep');
    // Over the cap the engine has no output lines, at a later byte: done all the same.
    const over = followOutput(had, record(120_000_000, 0));
    expect(over.refresh).toBe(true);
    expect(over.output.count).toBe(1_000);
    expect(followOutput(over.output, record(SIZE, 0)).output.done).toBe(true);
    // A restarted engine building its output again isn't either.
    expect(followOutput(had, record(10_000_000, 100)).refresh).toBe(false);
  });

  it('is done when its output is made from the whole file, an empty one included', () => {
    expect(feed([[SIZE - 1, 10]]).done).toBe(false);
    expect(feed([[SIZE, 10]]).done).toBe(true);
    const empty = followOutput(NO_OUTPUT, record(0, 0, { size: 0 })).output;
    expect(empty).toMatchObject({ done: true, count: 0 });
    expect(outputHeight(empty)).toBe(0);
  });
});

type Pending = { ask: PageAsk; resolve: (r: PageReply) => void; reject: (e: Error) => void };

/** Lets the replies' promise callbacks run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1)
    // oxlint-disable-next-line no-await-in-loop
    await Promise.resolve();
};

/** A whole reply from the output's first line. */
const reply = (lines: string[]): PageReply => ({
  of: 'output',
  from: 0,
  lines,
  cut: [],
  total: lines.length,
});

/** Output pages over a hand-run engine and clock. */
const harness = () => {
  const pending: Pending[] = [];
  let changes = 0;
  let clock = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const pages = createPages({
    of: 'output',
    request: (ask) =>
      new Promise<PageReply>((resolve, reject) => pending.push({ ask, resolve, reject })),
    onChange: () => {
      changes += 1;
    },
    now: () => clock,
    later: (fn, ms) => timers.push({ at: clock + ms, fn }),
  });
  const tick = (ms: number): void => {
    clock += ms;
    for (const t of timers.splice(0)) {
      if (t.at <= clock) t.fn();
      else timers.push(t);
    }
  };
  return { pages, pending, tick, changes: () => changes };
};

describe('output pages', () => {
  it('stops asking once a reply says the output is over the memory cap, until a reset', async () => {
    const { pages, pending, tick } = harness();
    pages.show(0, 50, 1_000);
    expect(pending).toHaveLength(1);
    const first = pending.splice(0)[0];
    first?.resolve({
      of: 'output',
      from: 0,
      lines: [],
      cut: [],
      total: 0,
      unavailable: 'over_memory_cap',
    });
    await settle();
    expect(pages.unavailable).toBe('over_memory_cap');
    tick(RETRY_MS * 100);
    pages.show(0, 50, 1_000);
    expect(pending).toHaveLength(0);
    // A new plan or file starts again.
    pages.reset();
    expect(pages.unavailable).toBeUndefined();
    pages.show(0, 50, 1_000);
    expect(pending).toHaveLength(1);
  });

  it('asks for one line on a probe, whatever the view, so an over-cap code comes', async () => {
    const { pages, pending } = harness();
    pages.probe();
    expect(pending.map((p) => p.ask)).toEqual([{ of: 'output', from: 0, count: 1 }]);
    pending.splice(0)[0]?.resolve({
      of: 'output',
      from: 0,
      lines: [],
      cut: [],
      total: 0,
      unavailable: 'over_memory_cap',
    });
    await settle();
    expect(pages.unavailable).toBe('over_memory_cap');
    // Not again once it knows.
    pages.probe();
    expect(pending).toHaveLength(0);
  });

  it('asks again for the lines in view on a refresh, for lines changed in place', async () => {
    const { pages, pending } = harness();
    pages.show(0, 3, 3);
    pending.splice(0)[0]?.resolve({
      of: 'output',
      from: 0,
      lines: ['{"count":1}', '{"count":2}', '{"count":3}'],
      cut: [],
      total: 3,
    });
    await settle();
    expect(pages.line(1)?.text).toBe('{"count":2}');
    pages.refresh();
    expect(pages.line(1)).toBeUndefined();
    expect(pending.map((p) => p.ask)).toEqual([{ of: 'output', from: 0, count: 3 }]);
    pending.splice(0)[0]?.resolve({
      of: 'output',
      from: 0,
      lines: ['{"count":10}', '{"count":20}', '{"count":30}'],
      cut: [],
      total: 3,
    });
    await settle();
    expect(pages.line(1)?.text).toBe('{"count":20}');
  });

  /** Output pages with the partial count of a running parse loaded. */
  const counted = async () => {
    const all = harness();
    all.pages.show(0, 1, 1);
    all.pending.splice(0)[0]?.resolve(reply(['{"count":9344}']));
    await settle();
    expect(all.pages.line(0)?.text).toBe('{"count":9344}');
    return all;
  };
  const incomplete: PageReply = { ...reply([]), unavailable: 'incomplete_aggregate' };

  it('keeps the lines it has on a probe, unless the reply says the output is gone', async () => {
    const { pages, pending } = await counted();
    pages.probe();
    expect(pages.line(0)?.text).toBe('{"count":9344}');
    pending.splice(0)[0]?.resolve(reply(['{"count":9344}']));
    await settle();
    expect(pages.line(0)?.text).toBe('{"count":9344}');
    expect(pages.unavailable).toBeUndefined();
    expect(pending).toHaveLength(0);
  });

  it('has none of the last plan’s lines left when the record of a stop still names that plan', async () => {
    // The last plan's output, whole and loaded; the count that came after it sent no record.
    const had = feed([[SIZE, 2]]);
    const { pages, pending } = harness();
    pages.show(0, 2, had.count);
    pending.splice(0)[0]?.resolve(reply(['{"n":1}', '{"n":2}']));
    await settle();
    const next = followOutput(had, record(SIZE, 2, { blocked: 'failed' }));
    expect(next.output.planId).toBe(had.planId);
    expect(pagesAfter(next)).toEqual({ pages: 'keep', probe: true });
    pages.probe();
    expect(pages.line(0)?.text).toBe('{"n":1}');
    pending.splice(0)[0]?.resolve(incomplete);
    await settle();
    // The viewer draws no line and no height while there is a code, whatever plan it's under.
    expect(pages.unavailable).toBe('incomplete_aggregate');
    pages.show(0, 2, had.count);
    expect(pending).toHaveLength(0);
  });

  it('has no line of a count left when a third plan’s stop follows it, whichever comes first', async () => {
    const count = { planId: 'q', aggregate: true as const };
    for (const replyFirst of [true, false]) {
      // A plain output, with a page asked for: the engine is already on the count, `q`.
      const had = feed([[1_000, 1]]);
      const { pages, pending } = harness();
      pages.show(0, 1, had.count);
      const [ask] = pending.splice(0);
      const answer = async () => {
        ask?.resolve(reply(['{"count":9344}']));
        await settle();
      };
      // oxlint-disable-next-line no-await-in-loop -- one order after the other
      if (replyFirst) await answer();
      // The stop's record names the count, whether or not its last state was seen.
      const next = followOutput(had, record(500, 1, { ...count, blocked: 'failed' }));
      expect(pagesAfter(next).pages).toBe('reset');
      pages.reset();
      // oxlint-disable-next-line no-await-in-loop -- one order after the other
      if (!replyFirst) await answer();
      expect(pages.line(0)).toBeUndefined();
      expect(isPartial(next.output)).toBe(true);
    }
  });

  it('sends a probe once a slot is free, and again after a failure', async () => {
    const { pages, pending, tick } = harness();
    pages.show(0, 400, 400);
    pages.probe();
    // Both slots are the view's.
    const [first, second] = pending.splice(0);
    expect([first?.ask.from, second?.ask.from]).toEqual([0, 200]);
    expect(pending).toHaveLength(0);
    first?.resolve(reply(Array.from({ length: 200 }, (_, i) => String(i))));
    await settle();
    const probe = { of: 'output', from: 0, count: 1 };
    expect(pending.map((p) => p.ask)).toEqual([probe]);
    pending.splice(0)[0]?.reject(new Error('no reply'));
    await settle();
    expect(pending).toHaveLength(0);
    tick(RETRY_MS);
    expect(pending.map((p) => p.ask)).toEqual([probe]);
    pending.splice(0)[0]?.resolve(incomplete);
    await settle();
    expect(pages.unavailable).toBe('incomplete_aggregate');
  });

  it('asks for the lines again once the parse goes on, and only for an aggregate it stopped in', async () => {
    const { pages, pending } = await counted();
    pages.probe();
    pending.splice(0)[0]?.resolve(incomplete);
    await settle();
    expect(pages.unavailable).toBe('incomplete_aggregate');
    pages.show(0, 0, 0);
    // A restarted engine counts again, under the same file and plan.
    pages.resume();
    expect(pages.unavailable).toBeUndefined();
    expect(pages.line(0)).toBeUndefined();
    pages.show(0, 1, 1);
    pending.splice(0)[0]?.resolve(reply(['{"count":400000}']));
    await settle();
    expect(pages.line(0)?.text).toBe('{"count":400000}');
    // Lines that were never dropped stay on the page.
    pages.resume();
    expect(pages.line(0)?.text).toBe('{"count":400000}');
    expect(pending).toHaveLength(0);
  });

  it('goes on saying the output is over the memory cap when the parse goes on', async () => {
    const { pages, pending } = harness();
    pages.probe();
    pending.splice(0)[0]?.resolve({ ...reply([]), unavailable: 'over_memory_cap' });
    await settle();
    pages.resume();
    expect(pages.unavailable).toBe('over_memory_cap');
  });

  it('ignores a code that comes late, once the parse goes on', async () => {
    const { pages, pending } = await counted();
    // A page of the view and the stop's probe are on the way when the parse goes on.
    pages.show(0, 2, 2);
    pages.probe();
    const [lines, probe] = pending.splice(0);
    pages.resume();
    lines?.resolve(incomplete);
    probe?.resolve(incomplete);
    await settle();
    expect(pages.unavailable).toBeUndefined();
    expect(pages.line(0)?.text).toBe('{"count":9344}');
    // The line the view still needs is asked for again.
    expect(pending.map((p) => p.ask)).toEqual([{ of: 'output', from: 1, count: 1 }]);
    pending.splice(0)[0]?.resolve({ ...reply(['{"count":2}']), from: 1, total: 2 });
    await settle();
    expect(pages.line(1)?.text).toBe('{"count":2}');
  });
});

/** `count` lines of the output from `from`, each naming the engine run that made it. */
const runPage = (run: string, from: number, count: number, total: number): PageReply => ({
  of: 'output',
  from,
  lines: Array.from(
    { length: Math.max(0, Math.min(count, total - from)) },
    (_, i) => `${run}${from + i}`,
  ),
  cut: [],
  total,
});

describe('a plain query’s lines once its output is whole (`renew`)', () => {
  const TOTAL = 1_000;

  /** Pages with the lines `[first, end)` in view and loaded, made by run `a`. */
  const loaded = async (first: number, end: number) => {
    const all = harness();
    /** Answers what was asked, from run `run`, with `have` lines made. */
    const answer = async (run: string, have = TOTAL): Promise<void> => {
      for (const { ask, resolve } of all.pending.splice(0))
        resolve(runPage(run, ask.from, ask.count, have));
      await settle();
    };
    /** Which runs the lines `[from, to)` come from; `-` for a line that isn't there. */
    const runs = (from: number, to: number): string => {
      const seen = new Set<string>();
      for (let i = from; i < to; i += 1) seen.add(all.pages.line(i)?.text[0] ?? '-');
      return [...seen].toSorted().join('');
    };
    all.pages.show(first, end, TOTAL);
    await answer('a');
    expect(runs(first, end)).toBe('a');
    return { ...all, answer, runs };
  };

  it('keeps the lines when the engine never answers', async () => {
    const { pages, pending, runs, tick } = await loaded(0, 50);
    pages.renew();
    expect(pending.map((p) => p.ask)).toEqual([{ of: 'output', from: 0, count: 200 }]);
    expect(runs(0, 50)).toBe('a');
    for (let i = 0; i < 5; i += 1) {
      pending.splice(0).forEach((p) => p.reject(new Error('no reply')));
      // oxlint-disable-next-line no-await-in-loop
      await settle();
      tick(RETRY_MS * 100);
    }
    expect(runs(0, 200)).toBe('a');
    // The crash was the fourth: nothing more is asked.
    pages.setDown(true);
    pages.hold();
    pending.splice(0).forEach((p) => p.reject(new Error('no reply')));
    await settle();
    tick(RETRY_MS * 100);
    pages.show(1, 51, TOTAL);
    expect(pending).toHaveLength(0);
    expect(runs(0, 200)).toBe('a');
  });

  it('replaces them in one step, which redraws, and drops the ones out of view too', async () => {
    const { pages, pending, answer, runs, changes } = await loaded(0, 200);
    pages.show(300, 350, TOTAL);
    await answer('a');
    pages.renew();
    const before = changes();
    expect(runs(200, 400)).toBe('a');
    await answer('b');
    expect(changes()).toBe(before + 1);
    expect(runs(200, 400)).toBe('b');
    expect(runs(0, 200)).toBe('-');
    expect(pending).toHaveLength(0);
    // Done: the lines are kept as any others.
    pages.show(0, 50, TOTAL);
    await answer('b');
    pages.show(300, 350, TOTAL);
    expect(pending).toHaveLength(0);
  });

  it('asks an engine with no lines at most once per block and RETRY_MS, and not after a stop', async () => {
    const { pages, pending, answer, runs, tick } = await loaded(150, 250);
    const asked = async (): Promise<number> => {
      let asks = 0;
      for (let i = 0; i < 40; i += 1) {
        asks += pending.length;
        // oxlint-disable-next-line no-await-in-loop
        await answer('b', 0);
        // Moving the view asks for nothing more either.
        pages.show(150 + (i % 2), 250, TOTAL);
        tick(RETRY_MS);
      }
      return asks;
    };
    pages.renew();
    expect(await asked()).toBe(2 * 40);
    pages.hold();
    await answer('b', 0);
    expect(await asked()).toBe(0);
    expect(runs(150, 250)).toBe('a');
    // The parse goes on.
    pages.resume();
    expect(pending.map((p) => p.ask.from)).toEqual([0, 200]);
    await answer('b');
    expect(runs(150, 250)).toBe('b');
    // Once they have come, neither a stop nor a restart asks again.
    pages.hold();
    pages.resume();
    expect(pending).toHaveLength(0);
  });

  it('says nothing of an answer to come when the lost request fails after a stop', async () => {
    const { pages, pending, runs, tick } = await loaded(0, 50);
    pages.renew();
    const [lost] = pending.splice(0);
    pages.hold();
    pages.probe();
    pending.splice(0)[0]?.resolve(runPage('b', 0, 1, 0));
    await settle();
    lost?.reject(new Error('timeout'));
    await settle();
    for (let i = 0; i < 40; i += 1) tick(RETRY_MS);
    expect(pages.reads.failed).toBe(1);
    expect(pending).toHaveLength(0);
    expect(pages.unanswered).toBe(false);
    expect(runs(0, 50)).toBe('a');
  });

  it('drops nothing for the stop’s one-line reply, or a reply from before', async () => {
    const { pages, pending, runs } = await loaded(0, 50);
    pages.show(300, 350, TOTAL);
    const [late] = pending.splice(0);
    pages.renew();
    const [again] = pending.splice(0);
    pages.hold();
    pages.probe();
    late?.resolve(runPage('b', 200, 200, TOTAL));
    await settle();
    const probe = pending.find((p) => p.ask.count === 1);
    probe?.resolve(runPage('b', 0, 1, TOTAL));
    await settle();
    expect(late?.ask.from).toBe(200);
    expect(probe).toBeDefined();
    expect(runs(0, 200)).toBe('a');
    expect(runs(200, 400)).toBe('-');
    // The answer itself still counts after the stop.
    again?.resolve(runPage('b', 200, 200, TOTAL));
    await settle();
    expect(runs(200, 400)).toBe('b');
    expect(runs(0, 200)).toBe('-');
  });

  it('shows the lines of a view that jumps to the one block that came', async () => {
    const { pages, pending, runs, changes } = await loaded(150, 250);
    pages.renew();
    const [first, second] = pending.splice(0);
    const before = changes();
    second?.resolve(runPage('b', 200, 200, TOTAL));
    await settle();
    expect(changes()).toBe(before + 1);
    expect(runs(150, 200)).toBe('-');
    first?.reject(new Error('lost'));
    await settle();
    pages.show(210, 300, TOTAL);
    expect(runs(210, 300)).toBe('b');
  });

  it('never puts new lines beside old ones after a stop, a half-loaded block’s included', async () => {
    const all = harness();
    const { pages, pending } = all;
    // The engine had made 100 lines of the block when they were asked for.
    pages.show(0, 150, 150);
    pending.splice(0)[0]?.resolve(runPage('a', 0, 150, 100));
    await settle();
    // Asked at once, though the block was waiting for its other lines.
    pages.renew();
    const [lost] = pending.splice(0);
    expect(lost?.ask).toEqual({ of: 'output', from: 0, count: 150 });
    lost?.reject(new Error('lost'));
    await settle();
    pages.hold();
    all.tick(RETRY_MS);
    const [again] = pending.splice(0);
    expect(again?.ask).toEqual({ of: 'output', from: 0, count: 150 });
    again?.resolve(runPage('b', 0, 150, 150));
    await settle();
    expect([pages.line(0)?.text, pages.line(149)?.text]).toEqual(['b0', 'b149']);
  });

  it('replaces every line from before a crash partway, whatever came during the second read', async () => {
    const { pages, answer, runs } = await loaded(0, 50);
    const had = feed([[SIZE / 2, 500]]);
    // The next engine starts over; the view moves on to lines the first never sent.
    const restarted = followOutput(had, record(SIZE / 4, 250));
    expect(pagesAfter(restarted).pages).toBe('keep');
    pages.show(200, 250, TOTAL);
    await answer('b');
    const whole = followOutput(restarted.output, record(SIZE, TOTAL));
    expect(pagesAfter(whole)).toEqual({ pages: 'renew', probe: false });
    pages.renew();
    await answer('b');
    expect(runs(200, 400)).toBe('b');
    pages.show(0, 50, TOTAL);
    await answer('b');
    expect(runs(0, 400)).toBe('b');
  });
});

describe('whether the engine is down for good (`hearDown`)', () => {
  it('follows the newest record, and leaves it as it was while there is none', () => {
    const { pages } = harness();
    hearDown(pages, record(SIZE, 1, { blocked: 'engine_down' }));
    expect(pages.down).toBe(true);
    // As for a moment after a bus crash.
    hearDown(pages, undefined);
    expect(pages.down).toBe(true);
    hearDown(pages, record(SIZE, 1, { blocked: 'failed' }));
    expect(pages.down).toBe(false);
    hearDown(pages, undefined);
    expect(pages.down).toBe(false);
  });
});

describe('a whole count whose final lines never came (isoloop/web#520)', () => {
  const count = { aggregate: true as const };
  const failed = { ...count, blocked: 'failed' as const };
  const down = { ...count, blocked: 'engine_down' as const };

  /** A count of `lines` lines that was just made from the whole file: its final lines are asked for. */
  const finishing = async (lines = 1) => {
    const all = harness();
    const had = feed([[1_000, lines]], NO_OUTPUT, count);
    all.pages.show(0, lines, lines);
    all.pending.splice(0)[0]?.resolve(reply(Array.from({ length: lines }, () => '{"count":1}')));
    await settle();
    const whole = followOutput(had, record(SIZE, lines, count));
    expect(pagesAfter(whole)).toEqual({ pages: 'refresh', probe: false });
    all.pages.refresh();
    expect(all.pages.loaded).toBe(false);
    const [final] = all.pending.splice(0);
    if (!final) throw new Error('the final lines were not asked for');
    return { ...all, whole: whole.output, final };
  };

  it('hides it once the engine that restarted says it has no output, and not before', async () => {
    const { pages, pending, whole } = await finishing();
    // On its way, with no stop.
    expect(isLost(whole, pages)).toBe(false);
    // The restarted engine stopped before its first slice.
    const next = followOutput(whole, record(0, 0, failed));
    expect(pagesAfter(next)).toEqual({ pages: 'keep', probe: true });
    pages.probe();
    expect(isLost(next.output, pages)).toBe(false);
    pending.splice(0)[0]?.resolve(reply([]));
    await settle();
    expect(pages.unavailable).toBeUndefined();
    expect(isLost(next.output, pages)).toBe(true);
    // The records alone don't say so.
    expect(isPartial(next.output)).toBe(false);
  });

  it('keeps the count when its final line comes, before or after the stop’s reply', async () => {
    for (const lineFirst of [true, false]) {
      // oxlint-disable eslint/no-await-in-loop -- one order after the other
      const { pages, pending, whole, final } = await finishing();
      const { output } = followOutput(whole, record(SIZE, 1, failed));
      pages.probe();
      const [probe] = pending.splice(0);
      if (lineFirst) final.resolve(reply(['{"count":60000}']));
      else probe?.resolve(reply([]));
      await settle();
      expect(isLost(output, pages)).toBe(!lineFirst);
      if (lineFirst) probe?.resolve(reply([]));
      else final.resolve(reply(['{"count":60000}']));
      await settle();
      expect(isLost(output, pages)).toBe(false);
      pages.setDown(true);
      expect(isLost(output, pages)).toBe(false);
      expect(pages.line(0)?.text).toBe('{"count":60000}');
      // oxlint-enable eslint/no-await-in-loop
    }
  });

  it('does not hide it once the parse goes on, though the last stop’s reply was empty', async () => {
    const { pages, pending, whole } = await finishing();
    pages.probe();
    pending.splice(0)[0]?.resolve(reply([]));
    await settle();
    expect(pages.empty).toBe(true);
    // The same output, running and stopped.
    expect(whole.stopped).toBe(false);
    expect(isLost(whole, pages)).toBe(false);
    expect(isLost({ ...whole, stopped: true }, pages)).toBe(true);
  });

  it('keeps waiting while the engine still has the count, or gives no answer', async () => {
    const { pages, pending, whole } = await finishing();
    const { output } = followOutput(whole, record(SIZE, 1, failed));
    pages.probe();
    pending.splice(0)[0]?.reject(new Error('no reply'));
    await settle();
    expect(isLost(output, pages)).toBe(false);
    pages.probe();
    pending.splice(0)[0]?.resolve(reply(['{"count":60000}']));
    await settle();
    expect(isLost(output, pages)).toBe(false);
  });

  it('hides it when the next query stops before its first slice, as on an output that was lost', async () => {
    const { pages, pending, whole } = await finishing();
    // The stop's record still names the count, whole; the engine is on the next query, with no output yet.
    const next = followOutput(whole, record(SIZE, 1, failed));
    expect(next.output.planId).toBe(whole.planId);
    expect(pagesAfter(next)).toEqual({ pages: 'keep', probe: true });
    pages.probe();
    pending.splice(0)[0]?.resolve(reply([]));
    await settle();
    expect(isPartial(next.output)).toBe(false);
    expect(isLost(next.output, pages)).toBe(true);
  });

  it('hides it at once when the engine is down for good, also in an editor that starts after', async () => {
    const { pages, whole } = await finishing();
    const next = followOutput(whole, record(SIZE, 1, down));
    expect(pagesAfter(next)).toEqual({ pages: 'keep', probe: false });
    expect(isPartial(next.output)).toBe(false);
    pages.setDown(true);
    expect(isLost(next.output, pages)).toBe(true);
    const fresh = followOutput(NO_OUTPUT, record(SIZE, 1, down)).output;
    const restarted = harness();
    restarted.pages.setDown(true);
    expect(isLost(fresh, restarted.pages)).toBe(true);
  });

  it('hides it once the bus refuses a request, with no stop, and not when a request only times out (isoloop/web#547)', async () => {
    const { pages, pending, tick, whole, final } = await finishing();
    final.reject(Object.assign(new Error('No reply'), { code: 'timeout' }));
    await settle();
    expect(isLost(whole, pages)).toBe(false);
    tick(RETRY_MS);
    pending.splice(0)[0]?.reject(Object.assign(new Error('any'), { code: 'bus_unavailable' }));
    await settle();
    expect(whole.stopped).toBe(false);
    expect(isLost(whole, pages)).toBe(true);
    // A count whose final line came stays.
    const kept = await finishing();
    kept.final.resolve(reply(['{"count":60000}']));
    await settle();
    kept.pages.probe();
    kept.pending.splice(0)[0]?.reject(Object.assign(new Error('any'), { code: 'bus_unavailable' }));
    await settle();
    expect(kept.pages.refused).toBe(true);
    expect(isLost(kept.whole, kept.pages)).toBe(false);
  });

  it('takes a refusal back once a probe is answered, with no other request on the way (isoloop/web#547)', async () => {
    const { pages, pending, tick, changes } = harness();
    pages.probe();
    pending.splice(0)[0]?.reject(Object.assign(new Error('any'), { code: 'bus_unavailable' }));
    await settle();
    expect(pages.refused).toBe(true);
    const before = changes();
    tick(RETRY_MS);
    const [again, ...others] = pending.splice(0);
    expect(others).toEqual([]);
    // A line, so only the refusal's end redraws.
    again?.resolve(reply(['{"count":60000}']));
    await settle();
    expect(pages.refused).toBe(false);
    expect(changes()).toBe(before + 1);
  });

  it('leaves "0 lines" for a count by with no groups, and a plain query’s lines', () => {
    const none = { loaded: false, empty: true, refused: true };
    for (const opts of [failed, down]) {
      const groups = followOutput(feed([[SIZE, 0]], NO_OUTPUT, count), record(SIZE, 0, opts));
      expect(groups.output).toMatchObject({ done: true, count: 0 });
      expect(isLost(groups.output, { ...none, down: opts === down })).toBe(false);
      const { aggregate: _aggregate, ...stop } = opts;
      const plain = followOutput(feed([[SIZE, 10]]), record(SIZE, 10, stop));
      expect(isLost(plain.output, { ...none, down: opts === down })).toBe(false);
    }
  });

  it('brings the count back when an engine counts again', async () => {
    const { pages, pending, whole } = await finishing();
    const lost = followOutput(whole, record(0, 0, failed)).output;
    pages.probe();
    pending.splice(0)[0]?.resolve(reply([]));
    await settle();
    expect(isLost(lost, pages)).toBe(true);
    // The viewer shows no lines, so it asks for none.
    pages.show(0, 0, 0);
    const again = followOutput(lost, record(1_000, 1, count));
    expect(again.turned).toBe('resumed');
    pages.resume();
    expect(pages.empty).toBe(false);
    expect(isLost(again.output, pages)).toBe(false);
    pages.show(0, 1, 1);
    pending.splice(0)[0]?.resolve(reply(['{"count":9344}']));
    await settle();
    const end = followOutput(again.output, record(SIZE, 1, count));
    expect(end).toMatchObject({ refresh: true, output: { done: true } });
    pages.refresh();
    pending.splice(0)[0]?.resolve(reply(['{"count":60000}']));
    await settle();
    expect(pages.line(0)?.text).toBe('{"count":60000}');
  });

  it('forgets the empty reply with the pages it was about', async () => {
    const { pages, pending } = harness();
    for (const act of ['probe', 'reset', 'refresh', 'resume'] as const) {
      pages.probe();
      pending.splice(0)[0]?.resolve(reply([]));
      // oxlint-disable-next-line no-await-in-loop
      await settle();
      expect(pages.empty).toBe(true);
      pages[act]();
      expect(pages.empty).toBe(false);
      pending.splice(0)[0]?.resolve(reply(['{"n":1}']));
      // oxlint-disable-next-line no-await-in-loop
      await settle();
    }
  });
});
