// The native builds' page parts (decisions 8 and 68): the store the editor
// reads with no bus, the engine on the main thread before and after its
// remote loads, and opening files with the Isoloop build's locks.
import type { LineError } from 'editor-contracts';
import type { EngineState } from 'editor-contracts/engine-port';
import { describe, expect, it, vi } from 'vitest';
import { fileLock, openLock, type Locks } from '../locks.ts';
import { createNativeFiles } from '../open-file.ts';
import { mainThreadEngine, type DriveDefaultEngine } from './engine.ts';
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

/** A parse loop as `./Engine`'s `driveDefaultEngine` gives it. */
const driver = () => ({
  open: vi.fn(),
  query: vi.fn(),
  page: vi.fn(async () => ({ of: 'input' as const, from: 0, lines: [], cut: [], total: 0 })),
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
