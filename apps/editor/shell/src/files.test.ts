import type { IsolateManifest } from '@isoloop/host';
import { describe, expect, it } from 'vitest';
import {
  createFiles,
  GENERATOR_GRANTS,
  GONE,
  keepTimeoutMs,
  NO_ANSWER,
  type Current,
  type FilesKernel,
} from './files.ts';
import { fileLock, openLock, type Locks } from './locks.ts';

/** Locks that record what is held now. */
function recordingLocks() {
  const held = new Map<string, number>();
  const locks: Locks = {
    async hold(name) {
      held.set(name, (held.get(name) ?? 0) + 1);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const n = (held.get(name) ?? 1) - 1;
        if (n === 0) held.delete(name);
        else held.set(name, n);
      };
    },
    ifFree: async (name, fn) => (held.has(name) ? false : fn()),
  };
  return { locks, held: () => [...held.keys()].toSorted() };
}

type Published = { topic: string; value: Record<string, unknown> };

/**
 * A kernel whose `file.opened` subscribers hear what is published, and whose
 * generator does what `generator` says with its manifest.
 */
function fakeKernel(
  generator: (m: IsolateManifest, k: FakeKernel) => void,
  keep: (id: string) => Promise<unknown> = async () => ({ refused: 'no_opfs' }),
) {
  const published: Published[] = [];
  const subscribers = new Set<(r: { value: never }) => void>();
  const listeners = {
    'isolate:crash': new Set<(e: { id: string; message?: string }) => void>(),
    'isolate:failed': new Set<(e: { id: string; message?: string }) => void>(),
  };
  const spawned: IsolateManifest[] = [];
  const stopped: string[] = [];
  const kernel = {
    published,
    spawned,
    stopped,
    async publish(topic: { name: string }, value: unknown) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a test record
      published.push({ topic: topic.name, value: value as Record<string, unknown> });
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- delivered as the bus would
      for (const fn of subscribers) fn({ value: value as never });
    },
    subscribe(_topic: unknown, fn: (r: { value: never }) => void) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    asked: [] as unknown[],
    timeouts: [] as number[],
    async request(
      topic: { name: string },
      value: { id: string },
      options: { timeoutMs: number; signal: AbortSignal },
    ) {
      kernel.asked.push({ topic: topic.name, value });
      kernel.timeouts.push(options.timeoutMs);
      const { signal } = options;
      return Promise.race([
        keep(value.id),
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
      ]);
    },
    spawn(manifest: IsolateManifest) {
      spawned.push(manifest);
      queueMicrotask(() => generator(manifest, kernel));
      return {
        stop: async () => {
          stopped.push(manifest.id);
        },
      };
    },
    on(
      event: 'isolate:crash' | 'isolate:failed',
      fn: (e: { id: string; message?: string }) => void,
    ) {
      listeners[event].add(fn);
      return () => listeners[event].delete(fn);
    },
    listening: () => listeners['isolate:crash'].size + listeners['isolate:failed'].size,
    fail(id: string, message: string) {
      for (const fn of listeners['isolate:failed']) fn({ id, message });
    },
    crash(id: string) {
      for (const fn of listeners['isolate:crash']) fn({ id });
    },
  };
  return kernel;
}
type FakeKernel = ReturnType<typeof fakeKernel>;

const IGNORE = (): void => {};

const ids = () => {
  let n = 0;
  return () => `id${(n += 1)}`;
};

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake has the calls the shell makes
const asKernel = (k: FakeKernel): FilesKernel => k as unknown as FilesKernel;

describe('createFiles', () => {
  it('publishes a dropped file as a handle, with a fresh id each time, and holds its id', async () => {
    const kernel = fakeKernel(() => {});
    const { locks, held } = recordingLocks();
    const opens: Current[] = [];
    const files = createFiles({
      kernel: asKernel(kernel),
      locks,
      generatorSrc: 'gen.js',
      newId: ids(),
      onOpen: (c) => opens.push(c),
    });
    const file = new File(['{"a":1}\n'], 'a.ndjson');
    await files.openFile(file);
    await files.openFile(file);
    expect(kernel.published.map((p) => p.value)).toEqual([
      { id: 'id1', name: 'a.ndjson', size: 8, file },
      { id: 'id2', name: 'a.ndjson', size: 8, file },
    ]);
    expect(kernel.published[0]?.topic).toBe('file.opened.v1');
    // Only the open file's id is held: the last one is free for a sweep.
    expect(held()).toEqual([openLock('id2')]);
    expect(opens.map((o) => o.stored)).toEqual([false, false]);
  });

  it('opens a stored file by path, sharing its file lock', async () => {
    const kernel = fakeKernel(() => {});
    const { locks, held } = recordingLocks();
    const files = createFiles({ kernel: asKernel(kernel), locks, generatorSrc: 'g', newId: ids() });
    await files.openStored({ name: 'x.ndjson', path: 'editor/files/x.ndjson', size: 3 });
    expect(kernel.published[0]?.value).toEqual({
      id: 'id1',
      name: 'x.ndjson',
      size: 3,
      path: 'editor/files/x.ndjson',
    });
    expect(held()).toEqual([fileLock('editor/files/x.ndjson'), openLock('id1')]);
  });

  it('spawns the generator with its config and grants, waits for its file, then stops it', async () => {
    const kernel = fakeKernel((m, k) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generator's config
      const config = m.config as { id: string; name: string };
      void k.publish(
        { name: 'file.opened.v1' },
        { id: config.id, name: config.name, size: 99, path: `editor/files/${config.name}` },
      );
    });
    const { locks, held } = recordingLocks();
    const opens: Current[] = [];
    const files = createFiles({
      kernel: asKernel(kernel),
      locks,
      generatorSrc: 'gen.js',
      newId: ids(),
      onOpen: (c) => opens.push(c),
    });
    await files.generate(10, 7);
    expect(kernel.spawned).toEqual([
      {
        id: 'generator-1',
        src: 'gen.js',
        config: { id: 'id1', name: 'logs-10mib-seed7.ndjson', seed: 7, bytes: 10 * 1024 * 1024 },
        grants: GENERATOR_GRANTS,
      },
    ]);
    expect(kernel.stopped).toEqual(['generator-1']);
    expect(opens).toEqual([{ id: 'id1', name: 'logs-10mib-seed7.ndjson', size: 99, stored: true }]);
    expect(held()).toEqual([fileLock('editor/files/logs-10mib-seed7.ndjson'), openLock('id1')]);
  });

  it('rejects when the generator fails, and lets go of the id', async () => {
    const kernel = fakeKernel((m, k) => k.fail(m.id, 'QuotaExceededError'));
    const { locks, held } = recordingLocks();
    const files = createFiles({ kernel: asKernel(kernel), locks, generatorSrc: 'g', newId: ids() });
    await expect(files.generate(1, 1)).rejects.toThrow('QuotaExceededError');
    expect(kernel.stopped).toEqual(['generator-1']);
    expect(held()).toEqual([]);
  });

  it('keeps waiting through a generator crash, and opens the file the restarted generator writes', async () => {
    // The first run crashes mid-write; the kernel restarts it, and the second run finishes.
    let runs = 0;
    const kernel = fakeKernel((m, k) => {
      runs += 1;
      if (runs === 1) {
        k.crash(m.id);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generator's config
        const config = m.config as { id: string; name: string };
        // The restarted generator writes the whole file and publishes it.
        setTimeout(() => {
          void k.publish(
            { name: 'file.opened.v1' },
            { id: config.id, name: config.name, size: 99, path: `editor/files/${config.name}` },
          );
        }, 0);
      }
    });
    const { locks } = recordingLocks();
    const opens: Current[] = [];
    const files = createFiles({
      kernel: asKernel(kernel),
      locks,
      generatorSrc: 'g',
      newId: ids(),
      onOpen: (c) => opens.push(c),
    });
    await files.generate(200, 1);
    expect(opens).toEqual([
      { id: 'id1', name: 'logs-200mib-seed1.ndjson', size: 99, stored: true },
    ]);
    expect(kernel.stopped).toEqual(['generator-1']);
  });

  it('gives each generator its own isolate id, so the next never finds one taken', async () => {
    const kernel = fakeKernel((m, k) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generator's config
      const config = m.config as { id: string; name: string };
      const file = new Blob(['x']);
      void k.publish(
        { name: 'file.opened.v1' },
        { id: config.id, name: config.name, size: 1, file },
      );
    });
    const { locks, held } = recordingLocks();
    const files = createFiles({ kernel: asKernel(kernel), locks, generatorSrc: 'g', newId: ids() });
    await files.generate(1, 1);
    await files.generate(1, 2);
    expect(kernel.spawned.map((m) => m.id)).toEqual(['generator-1', 'generator-2']);
    // In memory: no file lock, only the id's.
    expect(held()).toEqual([openLock('id2')]);
  });

  it('keeps the open file through file.keep, then holds the stored file too', async () => {
    const kernel = fakeKernel(
      () => {},
      async (id) => ({ path: `editor/files/kept-${id}-a.ndjson` }),
    );
    const { locks, held } = recordingLocks();
    const opens: Current[] = [];
    const files = createFiles({
      kernel: asKernel(kernel),
      locks,
      generatorSrc: 'g',
      newId: ids(),
      onOpen: (c) => opens.push(c),
    });
    expect(await files.keep()).toBeUndefined();
    await files.openFile(new File(['{}\n'], 'a.ndjson'));
    expect(await files.keep()).toEqual({ path: 'editor/files/kept-id1-a.ndjson' });
    expect(kernel.asked).toEqual([{ topic: 'file.keep.v1', value: { id: 'id1' } }]);
    expect(opens.at(-1)).toEqual({ id: 'id1', name: 'a.ndjson', size: 3, stored: true });
    expect(held()).toEqual([fileLock('editor/files/kept-id1-a.ndjson'), openLock('id1')]);
    // The next open lets go of both.
    await files.openFile(new File(['{}\n'], 'b.ndjson'));
    expect(held()).toEqual([openLock('id2')]);
  });

  it('changes nothing on a refusal, or for a file no longer open', async () => {
    let answer: (reply: unknown) => void = IGNORE;
    const kernel = fakeKernel(
      () => {},
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { locks, held } = recordingLocks();
    const opens: Current[] = [];
    const files = createFiles({
      kernel: asKernel(kernel),
      locks,
      generatorSrc: 'g',
      newId: ids(),
      onOpen: (c) => opens.push(c),
    });
    await files.openFile(new File(['{}\n'], 'a.ndjson'));
    const refused = files.keep();
    // The kept file's lock comes first, then the request.
    await new Promise((resolve) => setTimeout(resolve, 0));
    answer({ refused: 'no_space' });
    expect(await refused).toEqual({ refused: 'no_space' });
    // Kept, but another file opened meanwhile: that one isn't marked stored.
    const late = files.keep();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await files.openFile(new File(['{}\n'], 'b.ndjson'));
    answer({ path: 'editor/files/kept-id1-a.ndjson' });
    await late;
    expect(opens.map((o) => o.stored)).toEqual([false, false]);
    expect(held()).toEqual([openLock('id2')]);
  });

  it('lets go of a kept file’s lock taken after another open, and leaves that open alone', async () => {
    const kernel = fakeKernel(
      () => {},
      async (id) => ({ path: `editor/files/kept-${id}-a.ndjson` }),
    );
    const { locks: recording, held } = recordingLocks();
    // The kept file's lock is granted only when the gate opens.
    let openGate: () => void = IGNORE;
    const gated = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    const locks: Locks = {
      ...recording,
      async hold(name, mode) {
        if (name.startsWith('editor-file:')) await gated;
        return recording.hold(name, mode);
      },
    };
    const opens: Current[] = [];
    const files = createFiles({
      kernel: asKernel(kernel),
      locks,
      generatorSrc: 'g',
      newId: ids(),
      onOpen: (c) => opens.push(c),
    });
    await files.openFile(new File(['{}\n'], 'a.ndjson'));
    const keeping = files.keep();
    // Let the request answer, so keep waits on the lock.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await files.openFile(new File(['{}\n'], 'b.ndjson'));
    openGate();
    expect(await keeping).toEqual({ path: 'editor/files/kept-id1-a.ndjson' });
    expect(opens.at(-1)).toEqual({ id: 'id2', name: 'b.ndjson', size: 3, stored: false });
    expect(held()).toEqual([openLock('id2')]);
    // The next open releases id2 only, and nothing of id1 is left held.
    await files.openFile(new File(['{}\n'], 'c.ndjson'));
    expect(held()).toEqual([openLock('id3')]);
  });

  it('waits for a keep as long as the copy may take: 30 s and 250 ms a MiB', async () => {
    expect(keepTimeoutMs(0)).toBe(30_000);
    expect(keepTimeoutMs(200 * 1024 * 1024)).toBe(80_000);
    const kernel = fakeKernel(
      () => {},
      async (id) => ({ path: `editor/files/kept-${id}-a.ndjson` }),
    );
    const files = createFiles({
      kernel: asKernel(kernel),
      locks: recordingLocks().locks,
      generatorSrc: 'g',
      newId: ids(),
    });
    await files.openFile(new File([new Uint8Array(3 * 1024 * 1024)], 'a.ndjson'));
    await files.keep();
    expect(kernel.timeouts).toEqual([30_750]);
    expect(kernel.listening()).toBe(0);
  });

  it('fails a keep at once when the engine crashes, and not for another isolate', async () => {
    const kernel = fakeKernel(
      () => {},
      () => new Promise(() => {}),
    );
    const { locks, held } = recordingLocks();
    const opens: Current[] = [];
    const files = createFiles({
      kernel: asKernel(kernel),
      locks,
      generatorSrc: 'g',
      newId: ids(),
      onOpen: (c) => opens.push(c),
    });
    await files.openFile(new File(['{}\n'], 'a.ndjson'));
    const keeping = files.keep();
    let settled = false;
    void keeping.catch(() => {}).finally(() => (settled = true));
    kernel.crash('generator-1');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    kernel.crash('engine');
    await expect(keeping).rejects.toThrow('The engine stopped while it kept the file');
    expect(opens.map((o) => o.stored)).toEqual([false]);
    expect(held()).toEqual([openLock('id1')]);
    expect(kernel.listening()).toBe(0);
  });
  it('holds the kept file’s lock from before it asks, so a clear in another tab meanwhile skips it', async () => {
    const { locks, held } = recordingLocks();
    const kept = fileLock('editor/files/kept-id1-a.ndjson');
    // What another tab's "clear stored files" finds while the engine copies and renames.
    let clearFound: string[] = [];
    const kernel = fakeKernel(
      () => {},
      async (id) => {
        clearFound = held();
        return { path: `editor/files/kept-${id}-a.ndjson` };
      },
    );
    const files = createFiles({ kernel: asKernel(kernel), locks, generatorSrc: 'g', newId: ids() });
    await files.openFile(new File(['{}\n'], 'a.ndjson'));
    await files.keep();
    expect(clearFound).toContain(kept);
    expect(await locks.ifFree(kept, async () => 'removed')).toBe(false);
    expect(held()).toEqual([kept, openLock('id1')]);
  });

  it('lets go of the kept file’s lock on a refusal, a failure, or an answer for another path', async () => {
    const answers: Array<() => Promise<unknown>> = [
      async () => ({ refused: 'failed' }),
      async () => {
        throw Object.assign(new Error('No reply on file.keep.v1 within 30000 ms'), {
          code: 'timeout',
        });
      },
      async () => {
        throw Object.assign(new Error('no isolate can answer'), { code: 'no_responder' });
      },
      async () => ({ path: 'editor/files/elsewhere.ndjson' }),
    ];
    const kernel = fakeKernel(
      () => {},
      async () => (answers.shift() ?? (async () => ({ refused: 'failed' })))(),
    );
    const { locks, held } = recordingLocks();
    const files = createFiles({ kernel: asKernel(kernel), locks, generatorSrc: 'g', newId: ids() });
    await files.openFile(new File(['{}\n'], 'a.ndjson'));
    expect(await files.keep()).toEqual({ refused: 'failed' });
    expect(held()).toEqual([openLock('id1')]);
    // The engine never answered: readable, and nothing held.
    await expect(files.keep()).rejects.toThrow(NO_ANSWER);
    expect(held()).toEqual([openLock('id1')]);
    await expect(files.keep()).rejects.toThrow(NO_ANSWER);
    expect(held()).toEqual([openLock('id1')]);
    // Kept under another path: that one is held instead.
    expect(await files.keep()).toEqual({ path: 'editor/files/elsewhere.ndjson' });
    expect(held()).toEqual([fileLock('editor/files/elsewhere.ndjson'), openLock('id1')]);
  });

  it('holds a generated file’s lock from before the generator runs, so a clear meanwhile skips it', async () => {
    const { locks, held } = recordingLocks();
    const path = 'editor/files/logs-1mib-seed1.ndjson';
    let clearFound: string[] = [];
    const kernel = fakeKernel((m, k) => {
      clearFound = held();
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the generator's config
      const config = m.config as { id: string; name: string };
      void k.publish(
        { name: 'file.opened.v1' },
        { id: config.id, name: config.name, size: 1, path },
      );
    });
    const files = createFiles({ kernel: asKernel(kernel), locks, generatorSrc: 'g', newId: ids() });
    await files.generate(1, 1);
    expect(clearFound).toContain(fileLock(path));
    expect(held()).toEqual([fileLock(path), openLock('id1')]);
    // A failed generator lets go of it.
    const failing = fakeKernel((m, k) => k.fail(m.id, 'broke'));
    const other = recordingLocks();
    const again = createFiles({
      kernel: asKernel(failing),
      locks: other.locks,
      generatorSrc: 'g',
      newId: ids(),
    });
    await expect(again.generate(1, 1)).rejects.toThrow('broke');
    expect(other.held()).toEqual([]);
  });

  it('refuses to open a stored file gone before its lock was taken, holding nothing', async () => {
    const kernel = fakeKernel(() => {});
    const { locks, held } = recordingLocks();
    const asked: string[] = [];
    const files = createFiles({
      kernel: asKernel(kernel),
      locks,
      generatorSrc: 'g',
      newId: ids(),
      isStored: async (path) => {
        asked.push(path);
        // Asked with the lock already held.
        expect(held()).toContain(fileLock(path));
        return false;
      },
    });
    await expect(
      files.openStored({ name: 'x.ndjson', path: 'editor/files/x.ndjson', size: 3 }),
    ).rejects.toThrow(GONE);
    expect(asked).toEqual(['editor/files/x.ndjson']);
    expect(kernel.published).toEqual([]);
    expect(held()).toEqual([]);
  });
});
