import { describe, expect, it } from 'vitest';
import {
  MAX_SCROLL_PX,
  OVERSCAN,
  ROW_PX,
  VIEW_PX,
  VIEW_ROWS,
  isScaled,
  scrollTopFor,
  toScroll,
  toVirtual,
  viewAt,
  viewFrom,
} from './geometry.ts';
import { correction, rebase, scrolled, START, type Scroll } from './scroll.ts';
import { follow, NO_LINES, type Lines } from './lines.ts';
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
  it('places line n at n rows down below the cap', () => {
    const v = viewAt(100 * ROW_PX, 1_000);
    expect(v.heightPx).toBe(1_000 * ROW_PX);
    expect(v.first).toBe(100 - OVERSCAN);
    expect(v.end).toBe(100 + VIEW_ROWS + 1 + OVERSCAN);
    expect(v.topPx).toBe(v.first * ROW_PX);
  });

  it('keeps a part-scrolled row in line with the scroll offset', () => {
    const v = viewAt(100 * ROW_PX + 7, 1_000);
    expect(v.topPx + OVERSCAN * ROW_PX).toBe(100 * ROW_PX);
  });

  it('renders nothing with no lines, and everything for a short file', () => {
    expect(viewAt(0, 0)).toEqual({ heightPx: 0, first: 0, end: 0, topPx: 0 });
    const v = viewAt(500, 10);
    expect([v.first, v.end, v.topPx]).toEqual([0, 10, 0]);
  });

  it('caps the height for a million lines and still reaches both ends', () => {
    const total = 1_000_000;
    expect(viewAt(0, total).heightPx).toBe(MAX_SCROLL_PX);
    expect(viewAt(0, total).first).toBe(0);
    const bottom = viewAt(MAX_SCROLL_PX, total);
    expect(bottom.end).toBe(total);
    // The last line's bottom meets the viewport's bottom.
    const shownFirst = bottom.first + OVERSCAN;
    expect(shownFirst).toBe(total - VIEW_ROWS);
    const lastBottom = bottom.topPx + (total - bottom.first) * ROW_PX;
    expect(lastBottom).toBeCloseTo(MAX_SCROLL_PX, 6);
  });

  it('maps a line to a scroll offset and back, scaled or not', () => {
    for (const total of [5_000, 2_000_000]) {
      for (const line of [0, 1, 1_234, total - VIEW_ROWS]) {
        const v = viewAt(scrollTopFor(line, total), total);
        expect(Math.min(v.first + OVERSCAN, line)).toBe(line);
      }
    }
  });

  it('clamps offsets past either end', () => {
    expect(viewAt(-50, 100).first).toBe(0);
    expect(viewAt(1e9, 100).end).toBe(100);
    expect(viewAt(1e9, 100).topPx).toBeLessThanOrEqual(100 * ROW_PX - VIEW_PX + VIEW_PX);
  });
});

/** The 1-based line at the top of the view. */
const topLine = (s: Scroll, total: number): number =>
  viewFrom(s.virtual, s.top, total).first + OVERSCAN + 1;
/** The page doing what the viewer asks: scrolls, and its `scroll` event comes back. */
const settle = (s: Scroll, total: number): Scroll => {
  const want = correction(s, total);
  return want === undefined ? s : scrolled({ ...s, pending: want }, want, s.left, total);
};

describe('the line at the top while a file grows past the cap', () => {
  it('stays on its line as the total crosses the cap and grows on, before and after the page scrolls', () => {
    const totals = [60_000, 300_000, 400_000, 400_001, 650_000, 1_126_035];
    // Scrolled to line 50,000 with 60,000 lines parsed.
    let s = scrolled(START, scrollTopFor(49_999, totals[0] ?? 0), 0, totals[0] ?? 0);
    expect(topLine(s, 60_000)).toBe(50_000);
    for (const total of totals) {
      // The rows are drawn from the held line even before the page scrolls.
      expect(topLine(s, total)).toBe(50_000);
      s = settle(s, total);
      expect(topLine(s, total)).toBe(50_000);
      expect(Math.abs(s.top - toScroll(s.virtual, total))).toBeLessThan(1);
    }
    expect(isScaled(1_126_035)).toBe(true);
    // The page's offset went up as the scale grew; the line didn't move.
    expect(s.top).toBeLessThan(scrollTopFor(49_999, 60_000));
  });

  it('places the rows where the viewport is before the page scrolls', () => {
    const s = scrolled(START, scrollTopFor(99_999, 460_000), 0, 460_000);
    const v = viewFrom(s.virtual, s.top, 1_126_035);
    // The top line's row is at the viewport's top, whatever the offset.
    expect(v.topPx + OVERSCAN * ROW_PX).toBeCloseTo(s.top - (s.virtual % ROW_PX), 6);
  });

  it('takes the line a user scroll shows, scaled or not', () => {
    const total = 1_126_035;
    const s = scrolled(START, 0, 0, total);
    const down = scrolled(s, 4_000_000, 0, total);
    expect(down.virtual).toBeCloseTo(toVirtual(4_000_000, total), 6);
    // An event far from the offset asked for is the user's.
    const asked: Scroll = { ...down, pending: 100 };
    expect(scrolled(asked, 5_000_000, 0, total).virtual).toBeCloseTo(
      toVirtual(5_000_000, total),
      6,
    );
    // Below the cap an offset is its line.
    expect(scrolled(START, 2_000, 0, 1_000).virtual).toBe(2_000);
  });

  it('asks for no scroll below the cap, or once the page is there', () => {
    const s = scrolled(START, 12_340, 0, 100_000);
    expect(correction(s, 100_000)).toBeUndefined();
    expect(correction(s, 200_000)).toBeUndefined();
  });

  it('takes the line the offset shows for another file', () => {
    const s: Scroll = { top: 3_000_000, left: 5, virtual: 123 };
    expect(rebase(s, 1_000_000)).toEqual({
      top: 3_000_000,
      left: 5,
      virtual: toVirtual(3_000_000, 1_000_000),
    });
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
    for (let n = 0; n < 5; n += 1) e.pages.reset();
    expect(e.pending).toHaveLength(IN_FLIGHT);
  });

  it("asks again for the new view once an older generation's replies come back", async () => {
    const e = fakeEngine(1_000);
    e.pages.show(0, 500, 1_000);
    e.pages.reset();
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
    for (const p of stale)
      p.resolve({ of: 'input', from: 0, lines: ['old'], cut: [], total: 1_000 });
    await Promise.resolve();
    expect(e.pages.line(0)).toBeUndefined();
    await e.flush();
    expect(e.pages.line(0)?.text).toBe(e.text(0));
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

const progress = (id: string | undefined, lines: number) => ({
  ...(id === undefined ? {} : { id }),
  bytes: lines * 100,
  lines,
  ms: 0,
  reparsedBytes: 0,
});

describe('follow', () => {
  it('changes nothing for a record with no id, or none at all', () => {
    const had: Lines = { id: 'a', count: 500 };
    expect(follow(had, undefined)).toEqual({ lines: had, drop: false });
    expect(follow(had, progress(undefined, 0))).toEqual({ lines: had, drop: false });
    expect(follow(NO_LINES, progress(undefined, 0))).toEqual({ lines: NO_LINES, drop: false });
  });

  it('keeps the pages and never shortens the list while the id stays the same', () => {
    const had: Lines = { id: 'a', count: 500 };
    // A restarted engine resuming from a checkpoint below what it had shown.
    expect(follow(had, progress('a', 300))).toEqual({ lines: had, drop: false });
    expect(follow(had, progress('a', 800))).toEqual({
      lines: { id: 'a', count: 800 },
      drop: false,
    });
  });

  it('drops the pages on a new id and takes its count, at or above the last, or 0', () => {
    const had: Lines = { id: 'a', count: 500 };
    expect(follow(had, progress('b', 900))).toEqual({ lines: { id: 'b', count: 900 }, drop: true });
    expect(follow(had, progress('b', 500))).toEqual({ lines: { id: 'b', count: 500 }, drop: true });
    expect(follow(had, progress('b', 0))).toEqual({ lines: { id: 'b', count: 0 }, drop: true });
    expect(follow(NO_LINES, progress('a', 10))).toEqual({
      lines: { id: 'a', count: 10 },
      drop: true,
    });
  });

  it("with a reset, a new file never shows the last one's lines", async () => {
    const e = fakeEngine(1_000);
    e.pages.show(0, 10, 1_000);
    await e.flush();
    expect(e.pages.line(0)?.text).toBe(text(0));
    const next = follow({ id: 'a', count: 1_000 }, progress('b', 1_000));
    if (next.drop) e.pages.reset();
    expect(e.pages.line(0)).toBeUndefined();
  });
});
