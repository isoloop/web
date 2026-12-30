// The native builds' page parts (decisions 8 and 68): the store the editor
// reads with no bus, the engine on the main thread before and after its
// remote loads, and opening files with the Isoloop build's locks.
import type { LineError } from 'editor-contracts';
import type {
  EngineCall,
  EngineEvent,
  EnginePort,
  EngineState,
} from 'editor-contracts/engine-port';
import { describe, expect, it, vi } from 'vitest';
import { fileLock, openLock, type Locks } from '../locks.ts';
import { createNativeFiles } from '../open-file.ts';
import { CRASH_WHY, mainThreadEngine, workerEngine, type DriveDefaultEngine } from './engine.ts';
import { restartRule } from './restarts.ts';
import { createParseStore, ERRORS_KEPT, STARTED } from './store.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const stats = {
  records: 1,
  errors: 0,
  blank: 0,
  byLevel: {},
  byService: {},
  fields: {},
  other: { byLevel: 0, byService: 0, fields: 0 },
};

const state = (errors: LineError[], lines = 1): EngineState => ({
  errors,
  progress: { ...STARTED, id: 'f1', lines },
  stats,
  checkpoint: { id: 'f1', offset: lines, line: lines, stats },
  done: false,
});

describe('the native store', () => {
  it('keeps the newest progress, stats and checkpoint, and says when each changes', () => {
    const store = createParseStore(() => {});
    const heard = vi.fn();
    store.progress.subscribe(heard);
    expect(store.progress.get()).toBeUndefined();
    store.started();
    expect(store.progress.get()).toEqual(STARTED);
    store.state(state([], 5));
    expect(store.progress.get()).toMatchObject({ id: 'f1', lines: 5 });
    expect(store.stats.get()).toEqual(stats);
    expect(store.checkpoint()).toMatchObject({ offset: 5 });
    store.blocked({ ...STARTED, id: 'f1', blocked: 'failed' });
    expect(store.progress.get()).toMatchObject({ blocked: 'failed' });
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it('gives a new reader the errors it holds, then each new one, as `parse.errors` from earliest', () => {
    const store = createParseStore(() => {});
    const first = { id: 'f1', line: 1, reason: 'invalid_json' } as const;
    const second = { id: 'f1', line: 2, reason: 'not_an_object' } as const;
    store.state(state([first]));
    const read: LineError[] = [];
    const stop = store.errors((e) => read.push(e));
    store.state(state([second]));
    expect(read).toEqual([first, second]);
    stop();
    store.state(state([{ id: 'f1', line: 3, reason: 'invalid_json' }]));
    expect(read).toHaveLength(2);
  });

  it('keeps the last 1,000 errors, as the topic does', () => {
    const store = createParseStore(() => {});
    const errors = Array.from({ length: ERRORS_KEPT + 5 }, (_, i): LineError => ({
      id: 'f1',
      line: i + 1,
      reason: 'invalid_json',
    }));
    store.state(state(errors));
    const read: number[] = [];
    store.errors((e) => read.push(e.line));
    expect(read).toHaveLength(ERRORS_KEPT);
    expect(read[0]).toBe(6);
  });
});

describe('the native store once the engine is down for good (isoloop/web#526)', () => {
  it('repeats the last progress that named a file, past a restarted engine’s first record', () => {
    const failed = vi.fn();
    const store = createParseStore(failed);
    store.started();
    store.state(state([], 5));
    store.started();
    store.failed('gone');
    expect(store.progress.get()).toEqual({ ...state([], 5).progress, blocked: 'engine_down' });
    expect(failed).toHaveBeenCalledWith('gone');
  });

  it('replaces a stop’s code, whose advice no longer helps', () => {
    const store = createParseStore(() => {});
    store.blocked({ ...STARTED, id: 'f1', lines: 3, blocked: 'failed' });
    store.failed('gone');
    expect(store.progress.get()).toMatchObject({ id: 'f1', lines: 3, blocked: 'engine_down' });
  });

  it('repeats a record that names no file when none did, and says nothing when the engine never started (isoloop/web#546)', () => {
    const store = createParseStore(() => {});
    store.failed('gone');
    expect(store.progress.get()).toBeUndefined();
    store.started();
    store.failed('gone');
    expect(store.progress.get()).toEqual({ ...STARTED, blocked: 'engine_down' });
  });

  it('hears it from the worker’s fourth crash in a row, and not before', () => {
    const store = createParseStore(() => {});
    const ports: ((e: { data: EngineEvent }) => void)[] = [];
    const engine = workerEngine(
      () => ({
        postMessage: () => {},
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only messages are sent here
        addEventListener: ((type: string, fn: (e: { data: EngineEvent }) => void) => {
          if (type === 'message') ports.push(fn);
        }) as EnginePort['addEventListener'],
        terminate: () => {},
      }),
      store,
      { now: () => 0, after: (_ms, fn) => (fn(), () => {}) },
    );
    for (let n = 1; n <= 4; n += 1) {
      const port = ports.at(-1);
      port?.({ data: { event: 'started' } });
      port?.({ data: { event: 'state', state: state([], n) } });
      expect(store.progress.get()?.blocked).toBeUndefined();
      engine.crash();
      // What the ended worker had still sent changes nothing.
      port?.({ data: { event: 'state', state: state([], 99) } });
    }
    expect(store.progress.get()).toMatchObject({ lines: 4, blocked: 'engine_down' });
  });
});

/** A parse loop as `./Engine`'s `driveDefaultEngine` gives it. */
const driver = () => ({
  open: vi.fn(),
  query: vi.fn(),
  page: vi.fn(async () => ({ of: 'input' as const, from: 0, lines: [], cut: [], total: 0 })),
  block: vi.fn(),
  crash: vi.fn(),
  stop: vi.fn(async () => {}),
});

describe('the plain native engine on the main thread', () => {
  it('takes calls before its remote loads, and makes them in order once it has', async () => {
    const d = driver();
    let loaded: ((m: { driveDefaultEngine: DriveDefaultEngine }) => void) | undefined;
    const writer = vi.fn();
    const store = createParseStore(() => {});
    const engine = mainThreadEngine(
      () =>
        new Promise((resolve) => {
          loaded = resolve;
        }),
      writer,
      store,
    );
    const file = { id: 'f1', name: 'a.ndjson', size: 1, file: new Blob(['{}\n']) };
    engine.query({ map: ['a'] }, 'p1');
    engine.open(file);
    const page = engine.page({ of: 'input', from: 0, count: 1 });
    expect(store.progress.get()).toBeUndefined();
    const drive = vi.fn<DriveDefaultEngine>((options) => {
      // Its output goes through the writer worker (decision 80).
      expect(options.writer).toBe(writer);
      return d;
    });
    loaded?.({ driveDefaultEngine: drive });
    await page;
    expect(d.query).toHaveBeenCalledWith({ map: ['a'] }, 'p1');
    expect(d.open).toHaveBeenCalledWith(file, undefined);
    expect(d.query.mock.invocationCallOrder[0]).toBeLessThan(
      d.open.mock.invocationCallOrder[0] ?? 0,
    );
    expect(store.progress.get()).toEqual(STARTED);
    expect(engine.status.get()).toEqual({ up: true, restarts: 0 });
    // The controls call the loop at once; its crash stops the parse, and nothing restarts it.
    engine.block();
    engine.crash();
    expect(d.block).toHaveBeenCalledOnce();
    expect(d.crash).toHaveBeenCalledOnce();
    engine.stop();
    await settle();
    expect(d.stop).toHaveBeenCalledOnce();
  });

  it('says why when its remote doesn’t load, and fails pages', async () => {
    const failed = vi.fn();
    const engine = mainThreadEngine(
      () => Promise.reject(new Error('no remote')),
      vi.fn(),
      createParseStore(failed),
    );
    await expect(engine.page({ of: 'input', from: 0, count: 1 })).rejects.toThrow('no remote');
    expect(failed).toHaveBeenCalledWith('no remote');
  });

  it('says so when its remote has no driveDefaultEngine', async () => {
    const failed = vi.fn();
    const engine = mainThreadEngine(async () => ({}), vi.fn(), createParseStore(failed));
    const why = 'the engine remote has no driveDefaultEngine on ./Engine';
    await expect(engine.page({ of: 'input', from: 0, count: 1 })).rejects.toThrow(why);
    expect(failed).toHaveBeenCalledWith(why);
  });
});

describe('the restart rule, the kernel’s defaults (decision 97)', () => {
  it('waits 250 ms, 500 ms, then 1 s, and stays down on the fourth crash within 60 s', () => {
    let t = 0;
    const rule = restartRule(() => t);
    expect([10, 10, 10].map((ran) => ((t += 1_000), rule.crashed(ran)))).toEqual([250, 500, 1_000]);
    t += 1_000;
    expect(rule.crashed(10)).toBeUndefined();
  });

  it('stays down on a fourth crash after short runs, even spread past 60 s', () => {
    let t = 0;
    const rule = restartRule(() => t);
    for (const wait of [250, 500, 1_000]) {
      t += 40_000;
      expect(rule.crashed(30_000)).toBe(wait);
    }
    t += 40_000;
    expect(rule.crashed(30_000)).toBeUndefined();
  });

  it('stays down on the fourth quick crash after a worker that parsed for 90 s', () => {
    let t = 90_000;
    const rule = restartRule(() => t);
    // The run of 90 s makes this crash the first of a new count, not none.
    expect(rule.crashed(90_000)).toBe(250);
    t += 1_000;
    expect(rule.crashed(750)).toBe(500);
    t += 1_000;
    expect(rule.crashed(500)).toBe(1_000);
    t += 1_500;
    expect(rule.crashed(500)).toBeUndefined();
  });

  it('starts a new count after a run of 60 s or more', () => {
    let t = 0;
    const rule = restartRule(() => t);
    for (const _ of [1, 2, 3]) {
      t += 61_000;
      expect(rule.crashed(60_000)).toBe(250);
    }
  });

  it('drops a restart from the window at exactly 60 s, as the kernel does', () => {
    let t = 0;
    const rule = restartRule(() => t);
    // Long runs, so only the window counts.
    for (const _ of [1, 2, 3]) {
      expect(rule.crashed(60_000)).toBe(250 * 2 ** (t / 1_000));
      t += 1_000;
    }
    // The first restart, at 0, is 60 s old at 60 s: out of the window, so two are left.
    t = 60_000;
    expect(rule.crashed(60_000)).toBe(1_000);
  });

  it('counts a worker that never started as a short run', () => {
    let t = 0;
    const rule = restartRule(() => t);
    for (const _ of [1, 2, 3]) {
      t += 61_000;
      rule.crashed(undefined);
    }
    t += 61_000;
    expect(rule.crashed(undefined)).toBeUndefined();
  });
});

/**
 * Fake workers: each started one records its calls and can send events or
 * fail. With `errorOnEnd`, a worker's port reports an error as it's ended.
 */
function fakeWorkers(errorOnEnd = false) {
  const workers: {
    calls: EngineCall[];
    ended: boolean;
    send(event: EngineEvent): void;
    error(message: string): void;
  }[] = [];
  const start = (): EnginePort => {
    const message = new Set<(e: { data: EngineEvent }) => void>();
    const error = new Set<(e: { message?: string }) => void>();
    const w: (typeof workers)[number] = {
      calls: [],
      ended: false,
      send: (event) => {
        for (const fn of message) fn({ data: event });
      },
      error: (m) => {
        for (const fn of error) fn({ message: m });
      },
    };
    workers.push(w);
    return {
      postMessage: (call) => w.calls.push(call),
      addEventListener(type: 'message' | 'error', fn: never) {
        if (type === 'message') message.add(fn);
        else error.add(fn);
      },
      terminate: () => {
        w.ended = true;
        if (errorOnEnd) w.error('ended');
      },
    };
  };
  return { workers, start };
}

/** A worker engine on fake workers and a hand-moved clock. */
function workerSetup(errorOnEnd = false) {
  const { workers, start } = fakeWorkers(errorOnEnd);
  let t = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const failed = vi.fn();
  const store = createParseStore(failed);
  const engine = workerEngine(start, store, {
    now: () => t,
    after: (ms, fn) => {
      const timer = { at: t + ms, fn };
      timers.push(timer);
      return () => timers.splice(timers.indexOf(timer), 1);
    },
  });
  /** Moves the clock on by `ms`, running the timers due. */
  const pass = (ms: number): void => {
    t += ms;
    for (const timer of timers.filter((x) => x.at <= t)) {
      timers.splice(timers.indexOf(timer), 1);
      timer.fn();
    }
  };
  const last = () => workers.at(-1) ?? expect.fail('no worker');
  return { workers, engine, store, failed, pass, last };
}

describe('the native + worker engine’s restarts (decisions 93 and 97)', () => {
  const file = { id: 'f1', name: 'a.ndjson', size: 9, file: new Blob(['{}\n']) };

  it('starts a new worker after a crash, with the plan, then the file from its checkpoint', async () => {
    const { workers, engine, store, pass, last } = workerSetup();
    expect(engine.status.get()).toEqual({ up: false, restarts: 0 });
    // Not up until the worker says it started: the crash control waits for it.
    engine.crash();
    expect(workers).toHaveLength(1);
    last().send({ event: 'started' });
    expect(engine.status.get()).toEqual({ up: true, restarts: 0 });
    engine.query({ map: ['a'] }, 'p1');
    engine.open(file);
    last().send({ event: 'state', state: state([], 5) });
    const waiting = engine.page({ of: 'input', from: 0, count: 1 });
    engine.crash();
    expect(workers[0]?.ended).toBe(true);
    // Pages in flight reject, and pages asked while none runs too.
    await expect(waiting).rejects.toThrow();
    await expect(engine.page({ of: 'input', from: 0, count: 1 })).rejects.toThrow('restarting');
    expect(engine.status.get()).toEqual({ up: false, restarts: 0 });
    pass(249);
    expect(workers).toHaveLength(1);
    pass(1);
    expect(workers).toHaveLength(2);
    expect(last().calls).toEqual([
      { call: 'query', plan: { map: ['a'] }, planId: 'p1' },
      { call: 'open', file, from: { id: 'f1', offset: 5, line: 5, stats } },
    ]);
    last().send({ event: 'started' });
    expect(engine.status.get()).toEqual({ up: true, restarts: 1 });
    // The store keeps what it had: the new worker's states carry on from the checkpoint.
    expect(store.checkpoint()).toEqual({ id: 'f1', offset: 5, line: 5, stats });
  });

  it('opens another file from its start, not from the last file’s checkpoint', () => {
    const { engine, pass, last } = workerSetup();
    last().send({ event: 'started' });
    engine.open(file);
    last().send({ event: 'state', state: state([], 5) });
    const other = { ...file, id: 'f2' };
    engine.open(other);
    engine.crash();
    pass(250);
    expect(last().calls).toEqual([{ call: 'open', file: other }]);
  });

  it('takes one path for the crash control, a worker error and a remote that didn’t load, and stays down on the fourth', () => {
    const { workers, engine, failed, pass, last } = workerSetup();
    last().send({ event: 'started' });
    engine.crash();
    pass(250);
    last().error('boom');
    pass(500);
    last().send({ failed: { name: 'Error', message: 'no remote', dom: false } });
    pass(1_000);
    expect(workers).toHaveLength(4);
    expect(failed).not.toHaveBeenCalled();
    last().send({ event: 'started' });
    pass(1_000);
    engine.crash();
    pass(10_000);
    expect(workers).toHaveLength(4);
    expect(workers.every((w) => w.ended)).toBe(true);
    expect(failed).toHaveBeenCalledExactlyOnceWith(CRASH_WHY);
    // Two workers started, so one restart: the ones that never started don't count.
    expect(engine.status.get()).toEqual({ up: false, restarts: 1 });
  });

  it('counts a worker’s end once, when its port reports an error as it’s ended', () => {
    const { workers, engine, failed, pass, last } = workerSetup(true);
    last().send({ event: 'started' });
    engine.crash();
    pass(10_000);
    // One crash, one new worker: the error from the ended worker is not a second crash.
    expect(workers).toHaveLength(2);
    last().send({ event: 'started' });
    expect(engine.status.get()).toEqual({ up: true, restarts: 1 });
    expect(failed).not.toHaveBeenCalled();
  });

  it('keeps restarting a worker that runs 60 s between crashes', () => {
    const { workers, engine, failed, pass, last } = workerSetup();
    for (const _ of [1, 2, 3, 4, 5]) {
      last().send({ event: 'started' });
      pass(61_000);
      engine.crash();
      pass(250);
    }
    expect(workers).toHaveLength(6);
    expect(failed).not.toHaveBeenCalled();
  });

  it('blocks the running worker, and starts none once stopped', () => {
    const { workers, engine, pass, last } = workerSetup();
    last().send({ event: 'started' });
    engine.block();
    expect(last().calls).toEqual([{ call: 'block' }]);
    last().error('boom');
    engine.stop();
    pass(10_000);
    expect(workers).toHaveLength(1);
  });
});

/** Locks that record what is held now. */
function recordingLocks() {
  const held = new Set<string>();
  const locks: Locks = {
    async hold(name) {
      held.add(name);
      return () => held.delete(name);
    },
    ifFree: async (name, fn) => (held.has(name) ? false : fn()),
  };
  return { locks, held };
}

describe('opening files in the native builds', () => {
  it('hands each file to the engine with a fresh id, holding its locks as the Isoloop build does', async () => {
    const { locks, held } = recordingLocks();
    const open = vi.fn();
    const ids = ['a', 'b'];
    const onOpen = vi.fn();
    const files = createNativeFiles({ locks, newId: () => ids.shift() ?? 'x', open, onOpen });
    const file = new File(['{}\n'], 'one.ndjson');
    await files.openFile(file);
    expect(open).toHaveBeenCalledWith({ id: 'a', name: 'one.ndjson', size: 3, file });
    expect([...held]).toEqual([openLock('a')]);
    await files.openStored({ name: 'two', path: 'editor/files/two', size: 9 });
    expect(open).toHaveBeenLastCalledWith({
      id: 'b',
      name: 'two',
      size: 9,
      path: 'editor/files/two',
    });
    // The last open's lock goes once the next is with the engine.
    expect([...held].toSorted()).toEqual([fileLock('editor/files/two'), openLock('b')]);
    expect(onOpen).toHaveBeenLastCalledWith({ id: 'b', name: 'two', size: 9, stored: true });
  });

  it('refuses to generate or keep: both need the kernel', async () => {
    const files = createNativeFiles({
      locks: recordingLocks().locks,
      newId: () => 'a',
      open: vi.fn(),
    });
    await expect(files.generate(1, 1)).rejects.toThrow('needs the Isoloop build');
    await expect(files.keep()).rejects.toThrow('needs the Isoloop build');
  });
});
