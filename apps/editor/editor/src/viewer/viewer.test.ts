import { describe, expect, it } from 'vitest';
import {
  LAST_ROWS,
  MAX_SCROLL_PX,
  OVERSCAN,
  ROW_PX,
  VIEW_PX,
  VIEW_ROWS,
  viewAt,
} from './geometry.ts';
import {
  follow,
  heightFor,
  MAX_BYTES_PER_PX,
  NO_LINES,
  roomOf,
  topLine,
  type Lines,
} from './lines.ts';
import {
  BLOCK_LINES,
  IN_FLIGHT,
  KEEP_BLOCKS,
  MAX_RETRY_MS,
  RETRY_MS,
  createPages,
  type PageAsk,
  type PageReply,
} from './pages.ts';
import { busSize } from './size.ts';

describe('viewAt', () => {
  it('puts the top line at the viewport top, part-scrolled rows included', () => {
    const v = viewAt(100.25, 2_005);
    expect(v.shown).toBe(100);
    expect(v.first).toBe(100 - OVERSCAN);
    expect(v.end).toBe(100 + VIEW_ROWS + 1 + OVERSCAN);
    expect(v.topPx + (v.shown - v.first) * ROW_PX + 0.25 * ROW_PX).toBeCloseTo(2_005, 6);
  });

  it('starts at line 0 at the top', () => {
    expect(viewAt(0, 0)).toMatchObject({ first: 0, shown: 0, topPx: 0 });
  });
});

/** A progress record of the file `id`, `size` bytes, at `bytes` and `lines`. */
const record = (id: string | undefined, size: number, bytes: number, lines: number) => ({
  ...(id === undefined ? {} : { id, size }),
  bytes,
  lines,
  outputBytes: 0,
  outputLines: 0,
  ms: 0,
  reparsedBytes: 0,
});

/** Feeds records in order. */
const feed = (pairs: [bytes: number, lines: number][], size: number, id = 'a'): Lines =>
  pairs.reduce((had, [b, n]) => follow(had, record(id, size, b, n)).lines, NO_LINES);

/** A file of `total` lines of `perLine` bytes, parsed to `parsed` lines. */
const uniform = (total: number, perLine: number, steps: number[]): Lines =>
  feed(
    steps.map((n) => [n * perLine, n]),
    total * perLine,
  );

describe('the scroll range follows bytes (decision 86)', () => {
  const SIZE_LINES = 1_126_035;
  const PER = 186;
  const SIZE = SIZE_LINES * PER;

  it('sets the height once, from the first record past byte 0', () => {
    const a = uniform(SIZE_LINES, PER, [60_000]);
    expect(a.heightPx).toBe(heightFor(SIZE, 60_000 * PER, 60_000));
    expect(a.heightPx).toBe(MAX_SCROLL_PX);
    // Later records, at another rate, leave it.
    const b = follow(a, record('a', SIZE, 70_000 * PER, 90_000)).lines;
    expect(b.heightPx).toBe(a.heightPx);
    // A small file's height is its lines.
    expect(uniform(100, 50, [100]).heightPx).toBe(100 * ROW_PX);
  });

  it('shows the same line at an offset under a mark however far the parse gets', () => {
    const steps = [60_000, 120_000, 300_000, 400_000, 400_001, 650_000, 900_000, SIZE_LINES];
    let had = uniform(SIZE_LINES, PER, steps.slice(0, 1));
    const offsets = [0, 1, 123_456, 400_000];
    const first = offsets.map((o) => topLine(had, o));
    for (const n of steps.slice(1)) {
      had = follow(had, record('a', SIZE, n * PER, n)).lines;
      expect(offsets.map((o) => topLine(had, o))).toEqual(first);
    }
  });

  it('goes only down the file, and reaches every line once parsed', () => {
    // Uneven lines: a stretch of 10 KB lines between short ones.
    const pairs: [number, number][] = [];
    let b = 0;
    let n = 0;
    for (let step = 0; step < 300; step += 1) {
      const per = step >= 100 && step < 120 ? 10_000 : 150;
      b += per * 100;
      n += 100;
      pairs.push([b, n]);
    }
    const had = feed(pairs, b);
    const room = roomOf(had);
    let last = -1;
    let reached = 0;
    for (let px = 0; px <= room; px += 1) {
      const t = topLine(had, px);
      if (t < last) throw new Error(`went back at ${px}: ${last} to ${t}`);
      // Each line comes to the top, or into the last screen.
      if (Math.floor(t) > reached + 1 && reached < n - LAST_ROWS)
        throw new Error(`skipped line ${reached + 1} at ${px}`);
      reached = Math.max(reached, Math.floor(t));
      last = t;
    }
    expect(topLine(had, room)).toBe(n - LAST_ROWS);
  });

  it('with one mark at the end, is the linear scale', () => {
    const total = 5_000;
    const had = uniform(total, 80, [total]);
    const room = total * ROW_PX - VIEW_PX;
    for (const px of [0, 20, 12_340, room / 2, room]) {
      expect(topLine(had, px)).toBeCloseTo((px / room) * (total - LAST_ROWS), 6);
    }
  });

  it('moves a wheel notch a bounded number of lines while the file grows', () => {
    // As the review's probe: line 200,000 at the top, then the parse goes on.
    const had = uniform(SIZE_LINES, PER, [60_000, 500_000]);
    const room = roomOf(had);
    const top = (200_000 / SIZE_LINES) * room;
    const before = topLine(had, top);
    const grown = follow(had, record('a', SIZE, 520_000 * PER, 520_000)).lines;
    // Lines a notch of 120 px moves, at most: the range's lines per pixel, with room to spare.
    const bound = Math.ceil((120 * SIZE_LINES) / room) + 2;
    expect(Math.abs(topLine(grown, top + 120) - before)).toBeLessThan(bound);
    expect(Math.abs(topLine(grown, top - 120) - before)).toBeLessThan(bound);
    expect(topLine(grown, top + 120) / 1).toBeLessThan(200_100);
  });

  it('runs on at the rate so far past the last mark, over rows not parsed yet', () => {
    const had = uniform(SIZE_LINES, PER, [100_000]);
    const room = roomOf(had);
    const t = topLine(had, room / 2);
    expect(t).toBeGreaterThan(100_000);
    expect(t).toBeCloseTo(SIZE_LINES / 2 - LAST_ROWS * (100_000 / SIZE_LINES), -2);
  });
});

/**
 * A file of runs of lines, `[count, bytes per line]`, with a record about
 * every megabyte, one per line for longer lines, as the engine publishes.
 */
function shape(runs: [count: number, per: number][]): {
  pairs: [number, number][];
  size: number;
  n: number;
} {
  const pairs: [number, number][] = [];
  let bytes = 0;
  let n = 0;
  for (const [count, per] of runs) {
    const every = Math.max(1, Math.floor(1_000_000 / per));
    for (let done = 0; done < count;) {
      const step = Math.min(every, count - done);
      done += step;
      n += step;
      bytes += step * per;
      pairs.push([bytes, n]);
    }
  }
  return { pairs, size: bytes, n };
}

/** Every pixel of the range, 1 px at a time: steps back, the largest step, lines skipped. */
function walk(had: Lines): { back: number; most: number; skipped: number } {
  const room = roomOf(had);
  let last = topLine(had, 0);
  let reached = Math.floor(last);
  let back = 0;
  let most = 0;
  let skipped = 0;
  for (let px = 1; px <= room; px += 1) {
    const t = topLine(had, px);
    if (t < last) back += 1;
    most = Math.max(most, t - last);
    // Each line comes to the top, or into the last screen.
    if (Math.floor(t) > reached + 1 && reached < had.count - LAST_ROWS) skipped += 1;
    reached = Math.max(reached, Math.floor(t));
    last = t;
  }
  return { back, most, skipped };
}

const HUGE = 4 * 1024 * 1024;
const HUGE_FIRST: [number, number][] = [
  [3, HUGE],
  [300_000, 100],
];
const HUGE_LAST: [number, number][] = [
  [300_000, 100],
  [3, HUGE],
];
const LONG_FIRST: [number, number][] = [
  [500, 100_000],
  [300_000, 100],
];

describe("the range's floor: a pixel passes at most a screen of lines (decision 86)", () => {
  it('with huge lines first, gives the short ones room and reaches every line', () => {
    const { pairs, size, n } = shape(HUGE_FIRST);
    expect(pairs[0]).toEqual([HUGE, 1]);
    const had = feed(pairs, size);
    expect(had.heightPx).toBe(VIEW_PX + Math.ceil(size / MAX_BYTES_PER_PX));
    expect(roomOf(had)).toBeGreaterThan(0);
    expect(walk(had)).toMatchObject({ back: 0, skipped: 0 });
    expect(topLine(had, roomOf(had))).toBe(n - LAST_ROWS);
  }, 60_000);

  it('with huge lines last, is at the cap and reaches every line', () => {
    const { pairs, size, n } = shape(HUGE_LAST);
    const had = feed(pairs, size);
    expect(had.heightPx).toBe(MAX_SCROLL_PX);
    expect(walk(had)).toMatchObject({ back: 0, skipped: 0 });
    expect(topLine(had, roomOf(had))).toBe(n - LAST_ROWS);
  }, 60_000);

  it('moves at most a screen of lines a pixel, during the parse and once done', () => {
    for (const runs of [HUGE_FIRST, HUGE_LAST, LONG_FIRST]) {
      const { pairs, size } = shape(runs);
      for (const had of [feed(pairs.slice(0, pairs.length >> 1), size), feed(pairs, size)]) {
        expect(walk(had).most).toBeLessThanOrEqual(VIEW_ROWS);
      }
    }
  }, 120_000);

  it("shows the last screen within the range's last pixel", () => {
    const { pairs, size, n } = shape(HUGE_FIRST);
    const had = feed(pairs, size);
    const room = roomOf(had);
    expect(topLine(had, room - 0.125)).toBe(n - LAST_ROWS);
    expect(topLine(had, room - 1)).toBeLessThan(n - LAST_ROWS);
  });

  it('shows the last line of a file of a screen of lines, scrolled the few pixels a scrollbar leaves', () => {
    // 30 lines in one whole-file record: the height is exactly a viewport,
    // with no room, but a horizontal scrollbar leaves the page 15 px to scroll.
    const had = feed([[30 * 70, 30]], 30 * 70);
    expect(had.heightPx).toBe(VIEW_PX);
    expect(roomOf(had)).toBe(0);
    expect(topLine(had, 0)).toBe(0);
    // The rows follow the page's pixels, so line 30 ends at the viewport's
    // 585 px inside, above the bar, and never past the last screen.
    expect(topLine(had, 15)).toBe(0.75);
    expect(topLine(had, 40)).toBe(30 - LAST_ROWS);
    // A shorter file never scrolls past its top.
    expect(topLine(feed([[29 * 70, 29]], 29 * 70), 15)).toBe(0);
    // 31 lines have room, and their end is the last screen.
    const more = feed([[31 * 70, 31]], 31 * 70);
    expect(topLine(more, roomOf(more))).toBe(31 - LAST_ROWS);
  });

  it('never maps a later mark above an earlier one', () => {
    // A mark that would sit above the one before (its lines less its share of
    // a screen): the mapping keeps going down the file instead of back up.
    const size = 1_000;
    const had = feed(
      [
        [10, 10],
        [900, 11],
      ],
      size,
    );
    const tops = had.marks.map((m) => m.top);
    for (let i = 1; i < tops.length; i += 1)
      expect(tops[i]).toBeGreaterThanOrEqual(tops[i - 1] ?? 0);
    expect(tops[2]).toBeCloseTo(tops[1] ?? -1, 9);
    expect(walk(had).back).toBe(0);
  });

  it('keeps a whole-file first record exact', () => {
    const size = 3 * HUGE;
    expect(feed([[size, 3]], size).heightPx).toBe(3 * ROW_PX);
    expect(heightFor(size, size - 1, 3)).toBe(VIEW_PX + Math.ceil(size / MAX_BYTES_PER_PX));
  });
});

describe('busSize', () => {
  it('counts as the bus does', () => {
    expect(busSize('ab')).toBe(8);
    expect(busSize(1)).toBe(8);
    expect(busSize(null)).toBe(1);
    expect(busSize(true)).toBe(1);
    expect(busSize(['a'])).toBe(8 + 1 + 6);
    expect(busSize({ a: 1 })).toBe(8 + 6 + 8);
  });
});

const text = (i: number) => `{"i":${i}}`;

type Pending = { ask: PageAsk; resolve: (r: PageReply) => void; reject: (e: unknown) => void };

/** A file of `lines` lines, `parsed` of them there so far, served by hand. */
function fakeEngine(lines: number, opts: { maxLines?: number } = {}) {
  const pending: Pending[] = [];
  let parsed = lines;
  let clock = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const answer = (p: Pending): void => {
    const end = Math.min(
      p.ask.from + p.ask.count,
      parsed,
      p.ask.from + (opts.maxLines ?? Infinity),
    );
    const out: string[] = [];
    for (let i = p.ask.from; i < end; i += 1) out.push(text(i));
    p.resolve({ of: p.ask.of, from: p.ask.from, lines: out, cut: [], total: parsed });
  };
  let changes = 0;
  const pages = createPages({
    of: 'input',
    request: (ask) =>
      new Promise<PageReply>((resolve, reject) => pending.push({ ask, resolve, reject })),
    onChange: () => {
      changes += 1;
    },
    now: () => clock,
    later: (fn, ms) => timers.push({ at: clock + ms, fn }),
  });
  const flush = async (): Promise<void> => {
    for (let round = 0; round < 1_000 && pending.length > 0; round += 1) {
      for (const p of pending.splice(0)) answer(p);
      // oxlint-disable-next-line no-await-in-loop
      await Promise.resolve();
      // oxlint-disable-next-line no-await-in-loop
      await Promise.resolve();
    }
  };
  const tick = (ms: number): void => {
    clock += ms;
    for (const t of timers.splice(0)) {
      if (t.at <= clock) t.fn();
      else timers.push(t);
    }
  };
  return {
    pages,
    pending,
    flush,
    tick,
    text,
    setParsed: (n: number) => {
      parsed = n;
    },
    get changes() {
      return changes;
    },
  };
}

describe('createPages', () => {
  it('asks only for the blocks in view, at most IN_FLIGHT at once', async () => {
    const e = fakeEngine(100_000);
    e.pages.show(50_150, 50_700, 100_000);
    expect(e.pending).toHaveLength(IN_FLIGHT);
    expect(e.pending[0]?.ask).toEqual({ of: 'input', from: 50_000, count: 200 });
    await e.flush();
    for (let i = 50_150; i < 50_700; i += 1) expect(e.pages.line(i)?.text).toBe(e.text(i));
    expect(e.pages.line(49_999)).toBeUndefined();
    expect(e.pages.line(50_800)).toBeUndefined();
    expect(e.pages.reads.maxCount).toBeLessThanOrEqual(BLOCK_LINES);
    expect(e.changes).toBeGreaterThan(0);
  });

  it('asks again for the rest of a page cut short', async () => {
    const e = fakeEngine(1_000, { maxLines: 30 });
    e.pages.show(0, 60, 1_000);
    await e.flush();
    for (let i = 0; i < 60; i += 1) expect(e.pages.line(i)?.text).toBe(e.text(i));
  });

  it('waits for lines not parsed yet, then asks again', async () => {
    const e = fakeEngine(1_000);
    e.setParsed(50);
    e.pages.show(0, 100, 100);
    await e.flush();
    expect(e.pages.line(49)?.text).toBe(e.text(49));
    expect(e.pages.line(50)).toBeUndefined();
    e.setParsed(1_000);
    e.pages.show(0, 100, 1_000);
    expect(e.pending).toHaveLength(0);
    e.tick(RETRY_MS);
    await e.flush();
    expect(e.pages.line(99)?.text).toBe(e.text(99));
  });

  it('retries a failed request after RETRY_MS', async () => {
    const e = fakeEngine(1_000);
    e.pages.show(0, 10, 1_000);
    e.pending.splice(0).forEach((p) => p.reject(new Error('timeout')));
    await Promise.resolve();
    await Promise.resolve();
    expect(e.pages.reads.failed).toBe(1);
    expect(e.pending).toHaveLength(0);
    e.tick(RETRY_MS);
    await e.flush();
    expect(e.pages.line(0)?.text).toBe(e.text(0));
  });

  it('waits twice as long after each failure in a row, up to MAX_RETRY_MS, and RETRY_MS again after a reply', async () => {
    const e = fakeEngine(1_000);
    const fail = async (): Promise<void> => {
      e.pending.splice(0).forEach((p) => p.reject(new Error('timeout')));
      await Promise.resolve();
      await Promise.resolve();
    };
    e.pages.show(0, 10, 1_000);
    expect(e.pages.unanswered).toBe(false);
    const waits: number[] = [];
    for (let n = 0; n < 8; n += 1) {
      // oxlint-disable-next-line no-await-in-loop
      await fail();
      expect(e.pages.unanswered).toBe(true);
      let waited = 0;
      while (e.pending.length === 0 && waited < 60_000) {
        e.tick(50);
        waited += 50;
      }
      waits.push(waited);
    }
    expect(waits).toEqual([250, 500, 1_000, 2_000, 4_000, 8_000, 8_000, 8_000]);
    expect(MAX_RETRY_MS).toBe(8_000);
    // A reply ends the streak; the next failure waits RETRY_MS again.
    await e.flush();
    expect(e.pages.unanswered).toBe(false);
    expect(e.pages.line(0)?.text).toBe(text(0));
    e.pages.show(400, 410, 1_000);
    await fail();
    let waited = 0;
    while (e.pending.length === 0 && waited < 60_000) {
      e.tick(50);
      waited += 50;
    }
    expect(waited).toBe(RETRY_MS);
  });

  it('says that the engine isn’t answering only while a line in view is missing (isoloop/web#551)', async () => {
    const e = fakeEngine(100_000);
    e.pages.show(0, 50, 100_000);
    await e.flush();
    // Asked for, then scrolled past: its request fails after the reply for the view.
    e.pages.show(50_000, 50_050, 100_000);
    const [passed] = e.pending.splice(0);
    e.pages.show(90_000, 90_050, 100_000);
    await e.flush();
    passed?.reject(new Error('timeout'));
    await Promise.resolve();
    await Promise.resolve();
    expect(e.pages.reads.failed).toBe(1);
    expect(e.pages.unanswered).toBe(false);
    e.tick(MAX_RETRY_MS);
    expect(e.pending).toHaveLength(0);

    // The view moves to a missing line, and the engine doesn't answer.
    e.pages.show(50_000, 50_050, 100_000);
    e.pending.splice(0).forEach((p) => p.reject(new Error('timeout')));
    await Promise.resolve();
    await Promise.resolve();
    expect(e.pages.unanswered).toBe(true);
    // Back to lines that are there, and again to the missing ones: each redraws.
    let before = e.changes;
    e.pages.show(0, 50, 100_000);
    expect(e.pages.unanswered).toBe(false);
    expect(e.changes).toBe(before + 1);
    before = e.changes;
    // One line past the end of a loaded block is enough.
    e.pages.show(150, 201, 100_000);
    expect(e.pages.unanswered).toBe(true);
    expect(e.changes).toBe(before + 1);
    before = e.changes;
    // The last missing line comes.
    e.tick(MAX_RETRY_MS);
    await e.flush();
    expect(e.pages.unanswered).toBe(false);
    expect(e.changes).toBeGreaterThan(before);
  });

  it('asks nothing of an engine that is down for good, and says nothing of an answer to come', async () => {
    const e = fakeEngine(1_000);
    e.pages.show(0, 200, 1_000);
    await e.flush();
    e.pages.show(400, 410, 1_000);
    const [waiting] = e.pending.splice(0);
    e.pages.setDown(true);
    // The request it left waiting fails, as at the bus's timeout.
    waiting?.reject(new Error('timeout'));
    await Promise.resolve();
    await Promise.resolve();
    expect(e.pages.unanswered).toBe(false);
    e.tick(MAX_RETRY_MS);
    e.pages.show(600, 610, 1_000);
    e.pages.probe();
    e.pages.refresh();
    e.tick(MAX_RETRY_MS);
    expect(e.pending).toHaveLength(0);
    e.pages.reset();
    e.pages.show(600, 610, 1_000);
    expect(e.pending).toHaveLength(0);
  });

  it('takes its message back once the engine is down, and keeps the lines it has', async () => {
    const e = fakeEngine(1_000);
    e.pages.show(0, 200, 1_000);
    await e.flush();
    e.pages.show(400, 410, 1_000);
    e.pending.splice(0).forEach((p) => p.reject(new Error('timeout')));
    await Promise.resolve();
    await Promise.resolve();
    // It may still come back.
    expect(e.pages.unanswered).toBe(true);
    const before = e.changes;
    e.pages.setDown(true);
    expect(e.pages.unanswered).toBe(false);
    expect(e.changes).toBe(before + 1);
    e.tick(MAX_RETRY_MS);
    expect(e.pending).toHaveLength(0);
    expect(e.pages.line(0)?.text).toBe(text(0));
  });

  it('promises no lines once the bus refuses a request, by its code, until a reply comes (isoloop/web#547)', async () => {
    const e = fakeEngine(1_000);
    const fail = async (error: Error): Promise<void> => {
      e.pending.splice(0).forEach((p) => p.reject(error));
      await Promise.resolve();
      await Promise.resolve();
    };
    e.pages.show(400, 410, 1_000);
    // The message says it, the code doesn't.
    await fail(Object.assign(new Error('bus_unavailable'), { code: 'timeout' }));
    expect(e.pages.refused).toBe(false);
    expect(e.pages.unanswered).toBe(true);
    let before = e.changes;
    e.tick(MAX_RETRY_MS);
    await fail(Object.assign(new Error('any'), { code: 'bus_unavailable' }));
    expect(e.pages.refused).toBe(true);
    expect(e.pages.unanswered).toBe(false);
    expect(e.changes).toBe(before + 1);
    // A later timeout doesn't bring the promise back.
    e.tick(MAX_RETRY_MS);
    await fail(Object.assign(new Error('any'), { code: 'timeout' }));
    expect(e.pages.unanswered).toBe(false);
    before = e.changes;
    e.tick(MAX_RETRY_MS);
    await e.flush();
    expect(e.pages.refused).toBe(false);
    expect(e.changes).toBeGreaterThan(before);
    expect(e.pages.line(400)?.text).toBe(text(400));
  });

  it('asks at once for what the view and a probe still want if the engine comes back', async () => {
    const e = fakeEngine(1_000);
    e.pages.show(400, 410, 1_000);
    e.pending.splice(0).forEach((p) => p.reject(new Error('timeout')));
    await Promise.resolve();
    await Promise.resolve();
    e.pages.setDown(true);
    e.pages.probe();
    expect(e.pending).toHaveLength(0);
    e.pages.setDown(false);
    expect(e.pending.map((p) => p.ask)).toEqual([
      { of: 'input', from: 0, count: 1 },
      { of: 'input', from: 400, count: BLOCK_LINES },
    ]);
    await e.flush();
    expect(e.pages.line(400)?.text).toBe(text(400));
  });

  it('lets a block that waits less ask before a long back-off ends', async () => {
    const e = fakeEngine(100_000);
    e.pages.show(0, 10, 100_000);
    // Seven failures in a row: the next wait is the 8 s cap.
    for (let n = 0; n < 7; n += 1) {
      e.pending.splice(0).forEach((p) => p.reject(new Error('timeout')));
      // oxlint-disable-next-line no-await-in-loop
      await Promise.resolve();
      // oxlint-disable-next-line no-await-in-loop
      await Promise.resolve();
      if (n < 6) e.tick(MAX_RETRY_MS);
    }
    expect(e.pending).toHaveLength(0);
    // Elsewhere in the file, a page whose lines aren't parsed yet.
    e.setParsed(0);
    e.pages.show(1_000, 1_050, 100_000);
    expect(e.pending).toHaveLength(1);
    e.pending
      .splice(0)
      .forEach((p) => p.resolve({ of: 'input', from: p.ask.from, lines: [], cut: [], total: 0 }));
    await Promise.resolve();
    await Promise.resolve();
    e.setParsed(100_000);
    e.tick(RETRY_MS);
    expect(e.pending.map((p) => p.ask.from)).toContain(1_000);
  });

  it('never has more than IN_FLIGHT requests out, resets included', () => {
    const e = fakeEngine(400_000);
    e.pages.show(300_000, 300_070, 400_000);
    for (let n = 0; n < 5; n += 1) {
      e.pages.reset();
      e.pages.show(n * 1_000, n * 1_000 + 70, 400_000);
    }
    expect(e.pending).toHaveLength(IN_FLIGHT);
  });

  it("asks again for the new view once an older generation's replies come back", async () => {
    const e = fakeEngine(1_000);
    e.pages.show(0, 500, 1_000);
    e.pages.reset();
    e.pages.show(0, 500, 1_000);
    expect(e.pending).toHaveLength(IN_FLIGHT);
    await e.flush();
    expect(e.pages.line(0)?.text).toBe(text(0));
  });

  it('keeps at most KEEP_BLOCKS blocks, the nearest the view', async () => {
    const e = fakeEngine(1_000_000);
    for (let b = 0; b < KEEP_BLOCKS + 10; b += 1) {
      e.pages.show(b * BLOCK_LINES, b * BLOCK_LINES + 10, 1_000_000);
      // oxlint-disable-next-line no-await-in-loop
      await e.flush();
    }
    expect(e.pages.line(0)).toBeUndefined();
    const last = (KEEP_BLOCKS + 9) * BLOCK_LINES;
    expect(e.pages.line(last)?.text).toBe(e.text(last));
  });

  it('drops replies from before a reset', async () => {
    const e = fakeEngine(1_000);
    e.pages.show(0, 10, 1_000);
    const stale = e.pending.splice(0);
    e.pages.reset();
    e.pages.show(0, 10, 1_000);
    for (const p of stale)
      p.resolve({ of: 'input', from: 0, lines: ['old'], cut: [], total: 1_000 });
    await Promise.resolve();
    expect(e.pages.line(0)).toBeUndefined();
    await e.flush();
    expect(e.pages.line(0)?.text).toBe(e.text(0));
  });

  it('drops its pages on reset (a new id drops the cache)', async () => {
    const e = fakeEngine(1_000);
    e.pages.show(0, 10, 1_000);
    await e.flush();
    expect(e.pages.line(0)?.text).toBe(e.text(0));
    e.pages.reset();
    // Gone before anything is asked again.
    expect(e.pages.line(0)).toBeUndefined();
    expect(e.pages.line(9)).toBeUndefined();
  });

  it("asks a new file's first page from its top, never for the last file's view", async () => {
    const e = fakeEngine(10_000);
    e.pages.show(5_000, 5_051, 10_000);
    await e.flush();
    e.pages.reset();
    // Nothing for the old view on reset alone.
    expect(e.pending).toHaveLength(0);
    e.pages.show(0, 51, 10_000);
    expect(e.pending[0]?.ask).toEqual({ of: 'input', from: 0, count: BLOCK_LINES });
    expect(e.pending.every((p) => p.ask.from < 200)).toBe(true);
  });

  it('asks nothing once requests pending across a reset resolve, until the next show', async () => {
    const pending: { ask: PageAsk; resolve: (r: PageReply) => void }[] = [];
    const pages = createPages({
      of: 'input',
      request: (ask) => new Promise<PageReply>((resolve) => pending.push({ ask, resolve })),
      onChange: () => {},
    });
    pages.show(5_000, 5_451, 10_000);
    const stale = pending.splice(0);
    pages.reset();
    for (const p of stale)
      p.resolve({ of: 'input', from: p.ask.from, lines: ['old'], cut: [], total: 10_000 });
    await Promise.resolve();
    await Promise.resolve();
    // The freed slots ask nothing for the last file's view.
    expect(pending.map((p) => p.ask.from)).toEqual([]);
    pages.show(0, 51, 300);
    expect(pending.map((p) => p.ask.from)).toEqual([0]);
  });

  it('marks lines the engine cut', async () => {
    const e = fakeEngine(10);
    e.pages.show(0, 10, 10);
    const p = e.pending.splice(0)[0];
    p?.resolve({ of: 'input', from: 0, lines: ['a', 'b'], cut: [1], total: 10 });
    await Promise.resolve();
    expect(e.pages.line(0)).toEqual({ text: 'a', cut: false });
    expect(e.pages.line(1)).toEqual({ text: 'b', cut: true });
  });

  it('asks nothing after stop', () => {
    const e = fakeEngine(1_000);
    e.pages.stop();
    e.pages.show(0, 10, 1_000);
    expect(e.pending).toHaveLength(0);
  });
});

describe('follow', () => {
  it('changes nothing for a record with no id, or none at all', () => {
    const had = uniform(5_000, 50, [500]);
    expect(follow(had, undefined)).toEqual({ lines: had, drop: false });
    expect(follow(had, record(undefined, 0, 0, 0))).toEqual({ lines: had, drop: false });
    expect(follow(NO_LINES, record(undefined, 0, 0, 0))).toEqual({ lines: NO_LINES, drop: false });
  });

  it('keeps its marks and never shortens the list while the id stays the same', () => {
    const had = uniform(5_000, 50, [500]);
    // A restarted engine resuming from a checkpoint below what it had shown.
    expect(follow(had, record('a', 250_000, 300 * 50, 300))).toEqual({ lines: had, drop: false });
    const on = follow(had, record('a', 250_000, 800 * 50, 800)).lines;
    expect(on.count).toBe(800);
    expect(on.marks.map((m) => [m.bytes, m.lines])).toEqual([
      [0, 0],
      [25_000, 500],
      [40_000, 800],
    ]);
  });

  it('starts again on a new id, at or above the last count, or empty', () => {
    const had = uniform(5_000, 50, [500]);
    for (const [size, bytes, lines] of [
      [50_000, 50_000, 1_000],
      [25_000, 25_000, 500],
      [0, 0, 0],
    ] as const) {
      const next = follow(had, record('b', size, bytes, lines));
      expect(next.drop).toBe(true);
      expect(next.lines.id).toBe('b');
      expect(next.lines.count).toBe(lines);
      expect(next.lines.marks.length).toBe(bytes > 0 ? 2 : 1);
    }
    // An empty file has no range.
    expect(follow(had, record('b', 0, 0, 0)).lines.heightPx).toBeUndefined();
  });
});
