import { describe, expect, it } from 'vitest';
import { inLastSecond, longestGap, median } from './measure.ts';
import {
  clockStep,
  NO_CLOCK,
  clockMs,
  fileFigures,
  fileProgress,
  haltClock,
  nextClock,
  type ClockProgress,
} from './parse-clock.ts';
import { NONE, STRIP_TEXT } from './strip-text.ts';

const KIB = 1024;
const MIB = 1024 * KIB;

describe('the strip’s formats (decision 99)', () => {
  it('shows fps and ms as whole numbers', () => {
    expect(STRIP_TEXT.fps.value(59.6)).toBe('60 fps');
    expect(STRIP_TEXT.frameGap.value(16.4)).toBe('16 ms');
    expect(STRIP_TEXT.frameGap.value(0)).toBe('0 ms');
    expect(STRIP_TEXT.input.value(7.5)).toBe('8 ms');
  });

  it('says there was no input yet before any', () => {
    expect(STRIP_TEXT.input.value(null)).toBe('no input yet');
  });

  it('shows the parse time in seconds to one decimal, and a dash before a file', () => {
    expect(STRIP_TEXT.parseTime.value(12_400)).toBe('12.4 s');
    expect(STRIP_TEXT.parseTime.value(0)).toBe('0.0 s');
    expect(STRIP_TEXT.parseTime.value(undefined)).toBe(NONE);
  });

  it('shows the bytes parsed in MiB to one decimal from a 1 MiB file', () => {
    expect(STRIP_TEXT.parsed.value(37.5 * MIB, 200 * MIB)).toBe('37.5 of 200.0 MiB');
    expect(STRIP_TEXT.parsed.value(0, MIB)).toBe('0.0 of 1.0 MiB');
  });

  it('shows the bytes parsed in whole KiB, rounded up, under 1 MiB', () => {
    expect(STRIP_TEXT.parsed.value(300 * KIB + 1, 500 * KIB)).toBe('301 of 500 KiB');
    expect(STRIP_TEXT.parsed.value(0, MIB - 1)).toBe('0 of 1024 KiB');
    expect(STRIP_TEXT.parsed.value(10, 15)).toBe('1 of 1 KiB');
  });

  it('shows a dash for "Parsed" until a file is open', () => {
    expect(STRIP_TEXT.parsed.value(undefined, undefined)).toBe(NONE);
    expect(STRIP_TEXT.parsed.value(0, undefined)).toBe(NONE);
  });

  it('shows the bytes parsed again in KiB under 1 MiB, MiB from there, and a dash for none', () => {
    expect(STRIP_TEXT.parsedAgain.value(30 * KIB)).toBe('30 KiB');
    expect(STRIP_TEXT.parsedAgain.value(1)).toBe('1 KiB');
    expect(STRIP_TEXT.parsedAgain.value(3 * MIB)).toBe('3.0 MiB');
    // 1 MiB itself is in MiB; a byte less is in KiB.
    expect(STRIP_TEXT.parsedAgain.value(MIB)).toBe('1.0 MiB');
    expect(STRIP_TEXT.parsedAgain.value(MIB - 1)).toBe('1024 KiB');
    expect(STRIP_TEXT.parsed.value(MIB - 1, MIB)).toBe('1.0 of 1.0 MiB');
    expect(STRIP_TEXT.parsedAgain.value(0)).toBe(NONE);
    expect(STRIP_TEXT.parsedAgain.value(undefined)).toBe(NONE);
  });

  it('names the isolate editor’s reader', () => {
    expect(STRIP_TEXT.read('watch')).toBe('Stats read with: useWatch');
    expect(STRIP_TEXT.read('topic')).toBe('Stats read with: useTopic');
  });
});

/** A progress record for a 100-byte file. */
const at = (id: string | undefined, bytes: number, more: Partial<ClockProgress> = {}) => ({
  id,
  size: 100,
  bytes,
  ...more,
});

describe('the parse clock', () => {
  it('has no time before a file’s first record', () => {
    expect(nextClock(undefined, undefined, 5)).toBeUndefined();
    expect(nextClock(undefined, at(undefined, 0), 5)).toBeUndefined();
    expect(clockMs(undefined, 5)).toBeUndefined();
  });

  it('runs from the file’s first record and stops at its end', () => {
    let clock = nextClock(undefined, at('a', 10), 1_000);
    expect(clockMs(clock, 1_500)).toBe(500);
    clock = nextClock(clock, at('a', 100), 3_000);
    expect(clockMs(clock, 9_000)).toBe(2_000);
    // Later records for the file, a query's output, don't move it.
    clock = nextClock(clock, at('a', 100), 4_000);
    expect(clockMs(clock, 9_000)).toBe(2_000);
  });

  it('waits at a blocked record, and runs on when the parse does', () => {
    let clock = nextClock(undefined, at('a', 10), 0);
    clock = nextClock(clock, at('a', 20, { blocked: 'open_elsewhere' }), 1_000);
    expect(clockMs(clock, 5_000)).toBe(1_000);
    clock = nextClock(clock, at('a', 30), 6_000);
    expect(clockMs(clock, 7_000)).toBe(7_000);
  });

  it('starts again for another file', () => {
    let clock = nextClock(undefined, at('a', 100), 1_000);
    clock = nextClock(clock, at('b', 0), 8_000);
    expect(clockMs(clock, 8_250)).toBe(250);
  });

  it('holds at the last record once the engine stops for good', () => {
    let clock = nextClock(undefined, at('a', 10), 1_000);
    clock = nextClock(clock, at('a', 20), 2_000);
    clock = haltClock(clock);
    expect(clockMs(clock, 60_000)).toBe(1_000);
    // A later record for the same file keeps it held.
    clock = nextClock(clock, at('a', 30), 70_000);
    expect(clockMs(clock, 90_000)).toBe(1_000);
  });

  it('holds at the record before the page’s own, which says the engine is down for good', () => {
    const down = { blocked: 'engine_down' };
    let clock = nextClock(undefined, at('a', 10), 1_000);
    clock = nextClock(clock, at('a', 20), 2_000);
    clock = nextClock(clock, at('a', 20, down), 2_090);
    expect(clockMs(clock, 60_000)).toBe(1_000);
    // An ended parse keeps its time, and a file first heard of here has none.
    const ended = nextClock(nextClock(undefined, at('a', 10), 0), at('a', 100), 3_000);
    expect(clockMs(nextClock(ended, at('a', 100, down), 9_000), 9_500)).toBe(3_000);
    expect(clockMs(nextClock(clock, at('b', 5, down), 5_000), 9_000)).toBe(0);
  });

  it('runs a new file’s clock after a stop, from its first record on', () => {
    let clock = haltClock(nextClock(undefined, at('a', 10), 0));
    clock = nextClock(clock, at('b', 0), 100_000);
    expect(clockMs(clock, 100_500)).toBe(500);
    // Its second record doesn't freeze it.
    clock = nextClock(clock, at('b', 20), 101_000);
    expect(clockMs(clock, 102_000)).toBe(2_000);
    clock = nextClock(clock, at('b', 100), 103_000);
    expect(clockMs(clock, 109_000)).toBe(3_000);
  });

  it('keeps an ended parse’s time when the engine stops after', () => {
    let clock = nextClock(undefined, at('a', 10), 0);
    clock = nextClock(clock, at('a', 100), 3_000);
    expect(clockMs(haltClock(clock), 9_000)).toBe(3_000);
    expect(haltClock(undefined)).toBeUndefined();
  });

  it('stops at once for a file whose first record is its end', () => {
    const clock = nextClock(undefined, at('a', 100), 1_000);
    expect(clockMs(clock, 2_000)).toBe(0);
  });
});

describe('the main-thread measurements', () => {
  it('take the middle input latency, the upper one for an even count', () => {
    expect(median([])).toBeNull();
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 30, 20])).toBe(30);
  });

  it('find the longest gap between two frames', () => {
    expect(longestGap([])).toBe(0);
    expect(longestGap([5])).toBe(0);
    expect(longestGap([0, 16, 32, 150, 166])).toBe(118);
  });

  it('count the frames in the last second', () => {
    expect(inLastSecond([], 1_000)).toBe(0);
    expect(inLastSecond([0, 100, 999, 1_500, 1_999], 2_000)).toBe(2);
  });
});

describe('the progress "Parsed" reads', () => {
  it('is none before a file, and keeps the last file’s across a record that names none', () => {
    expect(fileProgress(undefined, at(undefined, 0))).toBeUndefined();
    const a = at('a', 40);
    expect(fileProgress(undefined, a)).toBe(a);
    // A restarted engine's first record names no file.
    expect(fileProgress(a, at(undefined, 0))).toBe(a);
    const b = at('b', 5);
    expect(fileProgress(a, b)).toBe(b);
  });
});

/** A progress record for a 100-byte file, with the bytes parsed again. */
const progress = (id: string | undefined, bytes: number, reparsedBytes = 0) => ({
  ...at(id, bytes),
  reparsedBytes,
});

describe('the parse figures the strip shows', () => {
  it('are the open file’s', () => {
    const clock = nextClock(undefined, at('a', 40), 1_000);
    expect(
      fileFigures({
        progress: progress('a', 40, 7),
        clock,
        openId: 'a',
        openSize: 100,
        now: 1_500,
      }),
    ).toEqual({ parseMs: 500, bytes: 40, size: 100, reparsed: 7 });
  });

  it('are a dash for a file opened since the last progress, as after the engine stopped', () => {
    const clock = haltClock(nextClock(undefined, at('a', 40), 1_000));
    expect(
      fileFigures({ progress: progress('a', 40, 7), clock, openId: 'b', openSize: 9, now: 5_000 }),
    ).toEqual({ parseMs: undefined, bytes: undefined, size: undefined, reparsed: undefined });
  });

  it('follow the progress before the page says which file is open', () => {
    const clock = nextClock(undefined, at('a', 40), 1_000);
    expect(
      fileFigures({
        progress: progress('a', 40),
        clock,
        openId: undefined,
        openSize: undefined,
        now: 2_000,
      }),
    ).toEqual({ parseMs: 1_000, bytes: 40, size: 100, reparsed: 0 });
  });

  it('are a dash before any file', () => {
    expect(
      fileFigures({
        progress: progress(undefined, 0),
        clock: undefined,
        openId: undefined,
        openSize: undefined,
        now: 0,
      }),
    ).toEqual({ parseMs: undefined, bytes: undefined, size: undefined, reparsed: undefined });
  });

  it('take the open file’s size where the progress has none', () => {
    const p = { id: 'a', bytes: 5, reparsedBytes: 0 };
    expect(
      fileFigures({ progress: p, clock: undefined, openId: 'a', openSize: 50, now: 0 }).size,
    ).toBe(50);
  });
});

describe('the clock as the strip steps it in each render', () => {
  it('hears a record once, however often the strip renders it', () => {
    const a = at('a', 10);
    const one = clockStep(NO_CLOCK, a, false, 1_000);
    expect(clockStep(one, a, false, 5_000)).toBe(one);
    expect(clockMs(one.clock, 1_000)).toBe(0);
    expect(clockMs(one.clock, 1_200)).toBe(200);
  });

  it('holds once at the stop, at a record heard in the same render', () => {
    const a = at('a', 10);
    const s = clockStep(NO_CLOCK, a, true, 1_000);
    expect(clockMs(s.clock, 9_000)).toBe(0);
    expect(clockStep(s, a, true, 9_000)).toBe(s);
    // A later record for the file keeps the hold.
    expect(clockMs(clockStep(s, at('a', 30), true, 9_000).clock, 20_000)).toBe(0);
  });

  it('lets a file opened after the stop run, from its first record on', () => {
    let s = clockStep(NO_CLOCK, at('a', 10), false, 0);
    s = clockStep(s, at('a', 20), true, 1_000);
    expect(clockMs(s.clock, 50_000)).toBe(1_000);
    s = clockStep(s, at('b', 0), true, 60_000);
    s = clockStep(s, at('b', 50), true, 61_000);
    expect(clockMs(s.clock, 62_000)).toBe(2_000);
  });
});
