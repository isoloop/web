import { describe, expect, it } from 'vitest';
import { figuresOf, median, quantile, rejections } from './figures.ts';
import type { Measured } from './passes.ts';
import type { Snapshot } from './probe.ts';

const snapshot = (over: Partial<Snapshot> = {}): Snapshot => ({
  now: 0,
  opened: 1_000,
  parsed: 5_000,
  size: 100,
  progress: [],
  frames: [],
  keys: [],
  scrolls: [],
  jumps: [],
  restarts: [],
  actions: [],
  problems: [],
  ...over,
});
const page = (over: Partial<Snapshot> = {}, more: Partial<Measured> = {}): Measured => ({
  stopped: false,
  errors: [],
  snapshot: snapshot(over),
  ...more,
});
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

describe('median and quantile', () => {
  it('take the middle, and the value at the share', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeUndefined();
    expect(quantile(range(100), 0.95)).toBe(95);
    expect(quantile([], 0.5)).toBeUndefined();
  });
});

describe('figuresOf', () => {
  it('times the parse from the open', () => {
    const f = figuresOf('undisturbed', page({ firstProgress: 1_020, firstOutputRow: 1_050 }));
    expect(f).toMatchObject({ parseMs: 4_000, firstProgressMs: 20, firstOutputMs: 50 });
  });

  it('measures a key from when it was sent, not from when the page heard it', () => {
    const sent = range(30).map((i) => 1_100 + i * 100);
    const keys = sent.map((at) => ({
      stamp: at + 40,
      heard: at + 40,
      frame: at + 45,
      echo: at + 50,
    }));
    const f = figuresOf('typing', page({ keys }, { sent }));
    expect(f).toMatchObject({ echoSamples: 30, echoP50Ms: 50, keyFrameP50Ms: 45, unshownKeys: 0 });
  });

  it('counts only keys sent during the parse, and gives no median for a few', () => {
    const sent = [900, 1_100, 4_900, 5_100];
    const keys = sent.map((at) => ({ stamp: at, heard: at, echo: at + 5 }));
    const f = figuresOf('typing', page({ keys }, { sent }));
    expect(f['echoSamples']).toBe(2);
    expect(f).not.toHaveProperty('echoP50Ms');
  });

  it('gives no 95th percentile from a few dozen keys', () => {
    const sent = range(30).map((i) => 1_100 + i * 100);
    const keys = sent.map((at) => ({ stamp: at, heard: at, echo: at + 5 }));
    const f = figuresOf('typing', page({ keys }, { sent }));
    expect(f).toHaveProperty('echoP50Ms');
    expect(f).not.toHaveProperty('echoP95Ms');
  });

  it('takes frames from the scrolled stretches only', () => {
    const frames = [...range(30).map((i) => 1_000 + i * 16), 1_500, 3_000];
    const f = figuresOf('scroll', page({ frames, scrolls: [[1_000, 1_464]] }));
    // 29 even gaps, and the one from the last frame in the stretch, 36 ms.
    expect(f).toMatchObject({ frameSamples: 30, longestFrameMs: 36, lateFrameShare: 3.33 });
  });

  it('counts a page read from when the jump was due, and leaves out kept rows', () => {
    const jumps = range(25).map((i) => ({
      due: i * 100,
      filled: i * 100 + 30,
      replies: i < 5 ? 0 : 1,
    }));
    const f = figuresOf('scroll', page({ jumps: [...jumps, { due: 9_000, replies: 0 }] }));
    expect(f).toMatchObject({ readSamples: 20, readP50Ms: 30 });
  });

  it('times the restart from the crash to the new engine’s records, and sums what each open read again', () => {
    const f = figuresOf(
      'crash',
      page({
        size: 2 ** 21,
        crash: { at: 2_000, bytes: 2 ** 20 },
        restarts: [2_300],
        progress: [
          { at: 1_900, bytes: 2 ** 20, again: 0 },
          // Sent before the crash, heard after it.
          { at: 2_010, bytes: 2 ** 20 + 10, again: 0 },
          { at: 2_350, bytes: 2 ** 19, again: 0 },
          { at: 2_500, bytes: 2 ** 20 + 20, again: 2 ** 20 },
        ],
      }),
    );
    expect(f).toMatchObject({ crashShare: 50, restartMs: 350, caughtUpMs: 500, againMiB: 1 });
  });
});

describe('rejections', () => {
  it('lets a clean run through', () => {
    expect(rejections('undisturbed', page())).toEqual([]);
  });
  it('leaves out a round whose typing published a plan', () => {
    expect(rejections('typing', page({ problems: ['a plan was published'] }))).toEqual([
      'a plan was published',
    ]);
  });
  it('leaves out a restart or a new worker nobody asked for, the bus’s included', () => {
    expect(rejections('scroll', page({ restarts: [1_500] }, { lateWorkers: ['/bus.js'] }))).toEqual(
      ['1 engine restarts, not 0', '1 workers started after the file was opened, not 0'],
    );
  });
  it('expects one restart of a crash, and none when the parse ended before it', () => {
    const crash = { at: 2_000, bytes: 50 };
    expect(
      rejections('crash', page({ crash, restarts: [2_300] }, { lateWorkers: ['/e.js'] })),
    ).toEqual([]);
    expect(rejections('crash', page())).toEqual(['the parse ended before the crash']);
  });
  it('leaves out a run with keys the page never heard', () => {
    expect(rejections('typing', page({}, { sent: [1_100] }))).toEqual(['1 keys sent, 0 heard']);
  });
  it('leaves out message counts that miss a thread', () => {
    const messages = { total: 5, byType: {}, threads: 3, of: 4 };
    expect(rejections('readers', page({}, { messages }))).toEqual([
      'messages counted in 3 threads of 4',
    ]);
  });
  it('keeps a page that stopped: that is a result', () => {
    expect(rejections('typing', { stopped: true, errors: ['the page crashed'] })).toEqual([]);
  });
});
