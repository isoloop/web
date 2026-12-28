import { describe, expect, it } from 'vitest';
import { crashProblem, figuresOf, forSummary, median, quantile, rejections } from './figures.ts';
import { Overran, settle, type Measured } from './passes.ts';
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
  feed: [],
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
  it('puts each reading in its own row', () => {
    const m = page(
      {},
      {
        cpu: { mainThread: 1, renderer: 2, browser: 3, other: 4 },
        memory: { startMb: 5, peakMb: 6, hwmMb: 7, samples: 1, sampleMs: 1 },
      },
    );
    expect(figuresOf('undisturbed', m)).toMatchObject({
      mainCpuS: 1,
      rendererCpuS: 2,
      browserCpuS: 3,
      otherCpuS: 4,
      startMb: 5,
      peakMb: 6,
      hwmMb: 7,
    });
    const actions = [
      { label: 'keep', start: 10, end: 11 },
      { label: 'generate', start: 20, end: 25 },
    ];
    expect(figuresOf('files', page({ actions }))).toMatchObject({ keepMs: 1, generateMs: 5 });
  });
  it('times the parse from the open', () => {
    const f = figuresOf(
      'undisturbed',
      page({ firstProgress: 1_020, firstOutputRow: { changed: 1_050, painted: 1_060 } }),
    );
    expect(f).toMatchObject({
      parseMs: 4_000,
      firstProgressMs: 20,
      firstOutputChangedMs: 50,
      firstOutputPaintedMs: 60,
    });
  });

  it('measures a key from when it was sent, not from when the page heard it', () => {
    const sent = range(30).map((i) => 1_100 + i * 100);
    const keys = sent.map((at) => ({
      stamp: at + 40,
      heard: at + 40,
      frame: at + 45,
      changed: at + 50,
      painted: at + 60,
    }));
    const f = figuresOf('typing', page({ keys }, { sent }));
    expect(f).toMatchObject({
      keyPaintedSamples: 30,
      keyChangedP50Ms: 50,
      keyPaintedP50Ms: 60,
      keyFrameP50Ms: 45,
      unshownKeys: 0,
    });
  });

  it('counts only keys sent during the parse, and gives no median for a few', () => {
    const sent = [900, 1_100, 4_900, 5_100];
    const keys = sent.map((at) => ({ stamp: at, heard: at, changed: at + 5, painted: at + 6 }));
    const f = figuresOf('typing', page({ keys }, { sent }));
    expect(f['keyPaintedSamples']).toBe(2);
    expect(f).not.toHaveProperty('keyPaintedP50Ms');
  });

  it('gives no 95th percentile from a few dozen keys', () => {
    const sent = range(30).map((i) => 1_100 + i * 100);
    const keys = sent.map((at) => ({ stamp: at, heard: at, changed: at + 5, painted: at + 6 }));
    const f = figuresOf('typing', page({ keys }, { sent }));
    expect(f).toHaveProperty('keyPaintedP50Ms');
    expect(f).not.toHaveProperty('keyPaintedP95Ms');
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
      changed: i * 100 + 30,
      painted: i * 100 + 40,
      replies: i < 5 ? 0 : 1,
    }));
    const f = figuresOf('scroll', page({ jumps: [...jumps, { due: 9_000, replies: 0 }] }));
    expect(f).toMatchObject({ readPaintedSamples: 20, readChangedP50Ms: 30, readPaintedP50Ms: 40 });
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
  it('adds up what each open read again, not only the last', () => {
    const again = [0, 2, 3, 0, 1, 4].map((mib, i) => ({
      at: 2_000 + i,
      bytes: i,
      again: mib * 2 ** 20,
    }));
    const crashed = { size: 9, crash: { at: 1_990, bytes: 1 }, restarts: [1_995] };
    const f = figuresOf('crash', page({ ...crashed, progress: again }));
    expect(f).toMatchObject({ againMiB: 7 });
  });
});

const memory = (samples: number) => ({
  memory: { startMb: 1, peakMb: 9, hwmMb: 12, samples, sampleMs: 1 },
});

describe('forSummary', () => {
  it('gives no sampled peak from a few samples, and keeps the kernel’s', () => {
    const figures = { peakMb: 9, hwmMb: 12 };
    expect(forSummary('undisturbed', figures, memory(2))).toEqual({ hwmMb: 12, memorySamples: 2 });
    // A 10 MiB parse in the published run has 5.
    expect(forSummary('undisturbed', figures, memory(5))).not.toHaveProperty('peakMb');
    expect(forSummary('undisturbed', figures, memory(9))).not.toHaveProperty('peakMb');
    expect(forSummary('undisturbed', figures, memory(10))).toMatchObject({ peakMb: 9 });
    expect(figures).toHaveProperty('peakMb');
  });
  it('leaves out an older run’s next frame, which was stamped at another point', () => {
    const old = { echoP50Ms: 20, keyFrameSamples: 30, keyFrameP50Ms: 8 };
    expect(forSummary('typing', old, {})).toEqual({ echoP50Ms: 20 });
    const now = { keyPaintedSamples: 30, keyFrameP50Ms: 8 };
    expect(forSummary('typing', now, {})).toEqual(now);
  });
  it('counts the frames of each page read, and not the one its jump was due in', () => {
    const frames = [0, 16, 32, 48, 64, 80, 96];
    const jumps = [
      { due: 10, painted: 33, replies: 1 },
      { due: 10, painted: 49, replies: 1 },
      { due: 10, painted: 97, replies: 1 },
      // Kept rows, and rows never painted.
      { due: 10, painted: 33, replies: 0 },
      { due: 10, replies: 1 },
    ];
    const raw = { snapshot: snapshot({ frames, jumps }) };
    expect(forSummary('scroll', { readPaintedSamples: 3 }, raw)).toEqual({
      readPaintedSamples: 3,
      'readFrames:2': 1,
      'readFrames:3': 1,
      'readFrames:4': 0,
      'readFrames:5': 1,
    });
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
  it('expects one restart of a crash', () => {
    const crash = { at: 2_000, bytes: 50 };
    const progress = [{ at: 2_000, bytes: 50, again: 0 }];
    const more = { crashAt: 0.5, lateWorkers: ['/e.js'] };
    expect(rejections('crash', page({ crash, progress, restarts: [2_300] }, more))).toEqual([]);
    expect(rejections('crash', page({ crash, progress, restarts: [] }, more))).toEqual([
      '0 engine restarts, not 1',
    ]);
    expect(rejections('crash', page({ crash, progress, restarts: [2_300, 2_900] }, more))).toEqual([
      '2 engine restarts, not 1',
    ]);
  });
  it('leaves out a run with keys the page never heard', () => {
    expect(rejections('typing', page({}, { sent: [1_100] }))).toEqual(['1 keys sent, 0 heard']);
  });
  it('leaves out what the page or the browser reported', () => {
    expect(rejections('undisturbed', page({}, { errors: ['the page crashed'] }))).toEqual([
      'the page crashed',
    ]);
    const endless = page();
    delete endless.snapshot?.parsed;
    expect(rejections('undisturbed', endless)).toEqual(['the parse never ended']);
  });
  it('leaves out a file that wasn’t kept or generated', () => {
    const actions = [
      { label: 'keep', start: 1, end: 2, message: 'Not enough storage to keep it.' },
      { label: 'generate', start: 3 },
    ];
    expect(rejections('files', page({ actions }))).toEqual([
      'not kept: Not enough storage to keep it.',
      'not generated: no answer',
    ]);
  });
});

/** What becomes of a page at `stage`, and why its round would run again. */
const after = (m: Partial<Measured>, crashed: boolean, thrown?: unknown) => {
  const out: Measured = { stopped: false, stage: 'parse', errors: [], ...m };
  settle(out, crashed, thrown);
  return { out, why: rejections('undisturbed', out), figures: figuresOf('undisturbed', out) };
};

describe('a run that ended early', () => {
  it('is a result when the page says it stopped, and gives no figures', () => {
    const stopped = snapshot({
      stop: 'The engine stopped: too many crashes',
      firstProgress: 1_020,
    });
    for (const thrown of [undefined, new Error('no totals in 10 s')]) {
      const { out, why, figures } = after({ snapshot: stopped }, false, thrown);
      expect(out).toMatchObject({ stopped: true, error: stopped.stop, stage: 'parse' });
      expect(why).toEqual([]);
      expect(figures).toEqual({});
    }
  });
  it('is a result when the page crashed', () => {
    const { out, why } = after({}, true, new Error('Target crashed'));
    expect(out).toMatchObject({ stopped: true, error: 'the page crashed' });
    expect(why).toEqual([]);
  });
  it('is a result when the parse ran over the time every build gets', () => {
    const late = new Overran('no end to the parse in 300 s');
    // With the page still answering, and without.
    for (const m of [{ snapshot: snapshot() }, {}]) {
      const { out, why } = after(m, false, late);
      expect(out).toMatchObject({ stopped: true, error: 'no end to the parse in 300 s' });
      expect(why).toEqual([]);
    }
  });
  it('runs again when the browser didn’t launch', () => {
    const { out, why } = after({ stage: 'launch' }, false, new Error('spawn failed'));
    expect(out).toMatchObject({ stopped: false, failed: true });
    expect(why).toEqual(['not measured, at launch: spawn failed']);
  });
  it('runs again on any other error, and when the page never had the file', () => {
    expect(after({ snapshot: snapshot() }, false, new Error('no answer')).why).toEqual([
      'not measured, at parse: no answer',
    ]);
    const unopened = snapshot();
    delete unopened.opened;
    expect(after({ snapshot: unopened }, false, new Overran('no end')).why).toEqual([
      'not measured, at parse: no end',
    ]);
  });
  it('leaves a page that finished as it is', () => {
    const { out, why } = after({ snapshot: snapshot() }, false);
    expect(out).toMatchObject({ stopped: false });
    expect(out.stage).toBeUndefined();
    expect(why).toEqual([]);
  });
});

/** Progress records of these bytes, 1 ms apart from 1,000. */
const records = (...bytes: number[]) =>
  bytes.map((b, i) => ({ at: 1_000 + i, bytes: b, again: 0 }));

describe('crashProblem', () => {
  it('wants the first record at or past the share', () => {
    const progress = records(20, 48, 52, 60);
    expect(
      crashProblem(snapshot({ progress, crash: { at: 1_002, bytes: 52 } }), 0.5),
    ).toBeUndefined();
    const other = 'the crash didn’t come at the first record past the set share';
    expect(crashProblem(snapshot({ progress, crash: { at: 1_001, bytes: 48 } }), 0.5)).toBe(other);
    expect(crashProblem(snapshot({ progress, crash: { at: 1_003, bytes: 60 } }), 0.5)).toBe(other);
  });
  it('refuses one far past the share, as a small file gives', () => {
    const progress = records(20, 80);
    expect(crashProblem(snapshot({ progress, crash: { at: 1_001, bytes: 80 } }), 0.5)).toContain(
      '30 points past the set share',
    );
  });
  it('says when the parse ended first', () => {
    expect(crashProblem(snapshot({ progress: records(20, 100) }), 0.5)).toBe(
      'the parse ended before the crash',
    );
  });
});

/** The counting script's figures for a reader that got `values`. */
const counted = (values: number, missed = 0) => ({
  total: 500,
  byType: {},
  stats: { messages: 28, values, missed },
  threads: 4,
  of: 4,
});

describe('the two readers', () => {
  const messages = counted(30);
  const watch = [
    { at: 900, head: 10, watches: 1, watchValues: 4, lags: [] },
    { at: 6_100, head: 50, watches: 1, watchValues: 34, lags: [] },
  ];
  const topic = [
    { at: 900, head: 10, lags: [0] },
    { at: 3_000, head: 40, lags: [7] },
    { at: 6_100, head: 50, lags: [2] },
  ];
  it('take the values since the open: a watch’s own, or a subscription’s place', () => {
    expect(figuresOf('readers', page({ feed: watch }, { messages }))).toMatchObject({
      topicRecords: 40,
      received: 30,
      readerMessages: 28,
      missed: 0,
    });
    expect(figuresOf('readers', page({ feed: topic }, { messages }))).toMatchObject({
      topicRecords: 40,
      received: 38,
      furthestBehind: 7,
    });
  });
  it('count once: one reader, every thread, and totals on both sides of the parse', () => {
    expect(rejections('readers', page({ feed: watch }, { messages }))).toEqual([]);
    expect(
      rejections('readers', page({ feed: topic.slice(1) }, { messages: counted(48) })),
    ).toEqual(['no totals from the inspection feed on both sides of the parse']);
    const two = topic.map((f) => Object.assign({ watches: 1 }, f));
    expect(rejections('readers', page({ feed: two }, { messages: counted(38) }))).toEqual([
      '2 readers on the topic, not 1',
    ]);
    const short = { ...messages, threads: 3 };
    expect(rejections('readers', page({ feed: watch }, { messages: short }))).toEqual([
      'messages counted in 3 threads of 4',
    ]);
  });
  it('leave the records missed in a gap out of the values, and keep the round', () => {
    const gap = page({ feed: topic }, { messages: counted(35, 3) });
    expect(figuresOf('readers', gap)).toMatchObject({ received: 35, missed: 3 });
    expect(rejections('readers', gap)).toEqual([]);
  });
  it('must agree: the feed’s totals and the messages the script counted', () => {
    expect(rejections('readers', page({ feed: topic }, { messages: counted(37) }))).toEqual([
      'the feed counts 38 values and the counting script 37',
    ]);
  });
});
