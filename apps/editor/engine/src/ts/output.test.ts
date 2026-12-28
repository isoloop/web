/* oxlint-disable eslint/no-await-in-loop -- engine calls are one at a time */
import { describe, expect, it, vi } from 'vitest';
import { PAGE_MAX_CHARS } from '../contract/engine.ts';
import {
  createMemoryOutput,
  createOpfsOutput,
  HELD_RETRY_MS,
  HELD_TRIES,
  utf8Length,
  type OutputDirectory,
  type OutputStore,
  type SyncHandle,
} from './output.ts';
import { createTsEngine } from './ts-engine.ts';

describe('utf8Length', () => {
  it.each(['', 'abc', 'café', '日本語', '🚀 ✓', '\uD800 lone', 'end \uDC00'])(
    'agrees with TextEncoder on %j',
    (text) => {
      expect(utf8Length(text)).toBe(new TextEncoder().encode(text).length);
    },
  );
});

describe('output in memory', () => {
  it('drops everything once past its cap, until cleared', async () => {
    const store = createMemoryOutput(10);
    await store.append(['abcd', 'efgh']); // 10 bytes with the \n
    expect(store).toMatchObject({ total: 2, full: false });
    await store.append(['i']);
    expect(store).toMatchObject({ total: 0, full: true });
    await store.append(['j']);
    expect(await store.page(0, 10)).toEqual({ lines: [], cut: [] });
    await store.clear();
    await store.append(['k']);
    expect(store).toMatchObject({ total: 1, full: false });
  });
});

const dataOf = (files: Map<string, Uint8Array>, name: string): Uint8Array =>
  files.get(name) ?? new Uint8Array(0);

/**
 * An OPFS directory in memory, counting the sync handles open at once. As in
 * a browser, a file with a handle open takes no second handle and can't be
 * removed.
 */
function fakeDirectory({ room = Infinity }: { room?: number } = {}) {
  const files = new Map<string, Uint8Array>();
  const held = new Map<string, number>();
  let open = 0;
  let opened = 0;
  let tries = 0;
  const dir: OutputDirectory = {
    async getFileHandle(name, { create }) {
      if (!files.has(name)) {
        if (!create) throw new DOMException('no such file', 'NotFoundError');
        files.set(name, new Uint8Array(0));
      }
      return {
        async createSyncAccessHandle(): Promise<SyncHandle> {
          tries += 1;
          if ((held.get(name) ?? 0) > 0)
            throw new DOMException('taken', 'NoModificationAllowedError');
          held.set(name, 1);
          open += 1;
          opened += 1;
          return {
            read(buffer, { at }) {
              const part = dataOf(files, name).subarray(at, at + buffer.length);
              buffer.set(part);
              return part.length;
            },
            write(buffer, { at }) {
              // Past `room`, what fits and the shorter count, as Firefox does at the quota.
              const fits = buffer.subarray(0, Math.max(0, Math.min(buffer.length, room - at)));
              const old = dataOf(files, name);
              const next = new Uint8Array(Math.max(old.length, at + fits.length));
              next.set(old);
              next.set(fits, at);
              files.set(name, next);
              return fits.length;
            },
            truncate(size) {
              files.set(name, dataOf(files, name).slice(0, size));
            },
            flush() {},
            close() {
              held.set(name, 0);
              open -= 1;
            },
          };
        },
      };
    },
    async removeEntry(name) {
      if ((held.get(name) ?? 0) > 0) throw new DOMException('taken', 'NoModificationAllowedError');
      files.delete(name);
    },
  };
  return {
    dir,
    files,
    get open() {
      return open;
    },
    get opened() {
      return opened;
    },
    /** Every `createSyncAccessHandle` call, refused ones included. */
    get tries() {
      return tries;
    },
  };
}

describe('output in OPFS', () => {
  it('writes lines to the file and pages them back, holding no handle between calls', async () => {
    const fake = fakeDirectory();
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    await store.append(['{"a":1}', '{"b":"café\r"}']);
    await store.append(['{"c":3}']);
    expect(fake.open).toBe(0);
    expect(new TextDecoder().decode(fake.files.get('out.ndjson'))).toBe(
      '{"a":1}\n{"b":"café\r"}\n{"c":3}\n',
    );
    expect(store.total).toBe(3);
    // The \r is the line's own: only the input drops one before a \n.
    expect(await store.page(1, 5)).toEqual({ lines: ['{"b":"café\r"}', '{"c":3}'], cut: [] });
    expect(await store.page(3, 5)).toEqual({ lines: [], cut: [] });
    expect(fake.open).toBe(0);
  });

  it('cuts a line past the page cap and keeps the page under it', async () => {
    const fake = fakeDirectory();
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    const long = 'é'.repeat(PAGE_MAX_CHARS + 10);
    const third = 'x'.repeat(PAGE_MAX_CHARS / 3);
    await store.append([long, third, third, third, third]);
    expect(await store.page(0, 5)).toEqual({ lines: [long.slice(0, PAGE_MAX_CHARS)], cut: [0] });
    expect(await store.page(1, 5)).toEqual({ lines: [third, third, third], cut: [] });
  });

  it('starts empty over a file a crashed engine left, empties on clear and removes it on close', async () => {
    const fake = fakeDirectory();
    fake.files.set('out.ndjson', new TextEncoder().encode('left over\n'));
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    expect(fake.files.get('out.ndjson')?.length).toBe(0);
    await store.append(['a']);
    await store.clear();
    expect(store.total).toBe(0);
    expect(fake.files.get('out.ndjson')?.length).toBe(0);
    await store.close();
    expect(fake.files.has('out.ndjson')).toBe(false);
  });

  it('throws QuotaExceededError on a short write, as Firefox gives at the quota, keeping the lines before', async () => {
    const fake = fakeDirectory({ room: 6 });
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    await store.append(['ab']);
    await expect(store.append(['cdef'])).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(store.total).toBe(1);
    expect(await store.page(0, 10)).toEqual({ lines: ['ab'], cut: [] });
    expect(fake.open).toBe(0);
  });

  it('fails a write while another holds the file at once, with one try, as a second tab would', async () => {
    const fake = fakeDirectory();
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    const other = await (
      await fake.dir.getFileHandle('out.ndjson', { create: false })
    ).createSyncAccessHandle();
    // Only the first open waits for a hold: with the clock stopped, a wait would never end.
    vi.useFakeTimers();
    try {
      const before = fake.tries;
      await expect(store.append(['a'])).rejects.toThrow(/taken/);
      expect(fake.tries - before).toBe(1);
    } finally {
      vi.useRealTimers();
    }
    other.close();
    await store.append(['a']);
    expect(store.total).toBe(1);
  });

  it('fails a page while another holds the file at once, with one try', async () => {
    const fake = fakeDirectory();
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    await store.append(['a']);
    const other = await (
      await fake.dir.getFileHandle('out.ndjson', { create: false })
    ).createSyncAccessHandle();
    vi.useFakeTimers();
    try {
      const before = fake.tries;
      await expect(store.page(0, 10)).rejects.toThrow(/taken/);
      expect(fake.tries - before).toBe(1);
    } finally {
      vi.useRealTimers();
    }
    other.close();
    expect(await store.page(0, 10)).toEqual({ lines: ['a'], cut: [] });
  });

  it('fails a clear while another holds the file at once, with one try', async () => {
    const fake = fakeDirectory();
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    await store.append(['a']);
    const other = await (
      await fake.dir.getFileHandle('out.ndjson', { create: false })
    ).createSyncAccessHandle();
    vi.useFakeTimers();
    try {
      const before = fake.tries;
      await expect(store.clear()).rejects.toThrow(/taken/);
      expect(fake.tries - before).toBe(1);
    } finally {
      vi.useRealTimers();
    }
    other.close();
    await store.clear();
    expect(fake.files.get('out.ndjson')?.length).toBe(0);
  });

  it('opens a file a crashed engine still holds once the hold ends (isoloop/web#462)', async () => {
    const fake = fakeDirectory();
    fake.files.set('out.ndjson', new TextEncoder().encode('left over\n'));
    const dead = await (
      await fake.dir.getFileHandle('out.ndjson', { create: false })
    ).createSyncAccessHandle();
    vi.useFakeTimers();
    try {
      let store: OutputStore | undefined;
      const opening = createOpfsOutput(fake.dir, 'out.ndjson').then((made) => {
        store = made;
      });
      // Chromium let go about 1.7 s after the restarted engine's first try.
      await vi.advanceTimersByTimeAsync(1_700);
      expect(store).toBeUndefined();
      dead.close();
      await vi.advanceTimersByTimeAsync(HELD_RETRY_MS);
      await opening;
      expect(store).toBeDefined();
      expect(fake.files.get('out.ndjson')?.length).toBe(0);
      expect(fake.open).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up after about 5 s while another still holds the file, as a second tab would', async () => {
    const fake = fakeDirectory();
    const other = await (
      await fake.dir.getFileHandle('out.ndjson', { create: true })
    ).createSyncAccessHandle();
    vi.useFakeTimers();
    try {
      let settled = false;
      const opening = createOpfsOutput(fake.dir, 'out.ndjson').finally(() => {
        settled = true;
      });
      const refused = expect(opening).rejects.toMatchObject({
        name: 'NoModificationAllowedError',
      });
      await vi.advanceTimersByTimeAsync((HELD_TRIES - 1) * HELD_RETRY_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await refused;
    } finally {
      vi.useRealTimers();
      other.close();
    }
  });

  it('tries a held file again only while waiting for a hold, not on another error', async () => {
    const dir: OutputDirectory = {
      getFileHandle: async () => ({
        createSyncAccessHandle: () => Promise.reject(new DOMException('disk gone', 'UnknownError')),
      }),
      removeEntry: async () => {},
    };
    await expect(createOpfsOutput(dir, 'out.ndjson')).rejects.toMatchObject({
      name: 'UnknownError',
    });
  });

  it('leaves the file in place, with no error, when another holds it at close', async () => {
    const fake = fakeDirectory();
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    await store.append(['a']);
    const other = await (
      await fake.dir.getFileHandle('out.ndjson', { create: false })
    ).createSyncAccessHandle();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store.close();
    expect(fake.files.has('out.ndjson')).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    other.close();
  });

  it('says so when the file fails to go at close for another reason', async () => {
    const fake = fakeDirectory();
    const store = await createOpfsOutput(fake.dir, 'out.ndjson');
    const dir: OutputDirectory = {
      ...fake.dir,
      removeEntry: () => Promise.reject(new DOMException('disk gone', 'UnknownError')),
    };
    const broken = await createOpfsOutput(dir, 'other.ndjson');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store.close();
    expect(warn).not.toHaveBeenCalled();
    await broken.close();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('opens a new file while another holds the last file’s output', async () => {
    const fake = fakeDirectory();
    const engine = createTsEngine({
      openOutput: (id) => createOpfsOutput(fake.dir, `${id}.ndjson`),
    });
    await engine.open({ id: 'one', name: 'one.ndjson', blob: new Blob(['{"a":1}\n']) });
    while (!(await engine.parse()).done);
    const other = await (
      await fake.dir.getFileHandle('one.ndjson', { create: false })
    ).createSyncAccessHandle();
    await engine.open({ id: 'two', name: 'two.ndjson', blob: new Blob(['{"a":2}\n']) });
    while (!(await engine.parse()).done);
    expect(await engine.page({ of: 'output', from: 0, count: 10 })).toMatchObject({
      lines: ['{"a":2}'],
    });
    other.close();
  });

  it('has no file open after an open whose output fails', async () => {
    const engine = createTsEngine({
      openOutput: (id) =>
        id === 'bad'
          ? Promise.reject(new DOMException('taken', 'NoModificationAllowedError'))
          : Promise.resolve(createMemoryOutput()),
    });
    await engine.open({ id: 'good', name: 'good.ndjson', blob: new Blob(['{"a":1}\n']) });
    await expect(
      engine.open({ id: 'bad', name: 'bad.ndjson', blob: new Blob(['{"a":2}\n']) }),
    ).rejects.toThrow(/taken/);
    await expect(engine.parse()).rejects.toThrow(/no file is open/);
  });

  it('serves the engine the same output as memory does', async () => {
    const fake = fakeDirectory();
    const text = ['{"level":"error","n":1}', '{"level":"info"}', '{"level":"error","n":2}'].join(
      '\n',
    );
    const engine = createTsEngine({
      openOutput: (id) => createOpfsOutput(fake.dir, `${id}.ndjson`),
    });
    engine.query({ filter: [{ field: 'level', eq: 'error' }], map: ['n'] });
    await engine.open({ id: 'f', name: 'f.ndjson', blob: new Blob([text]) });
    while (!(await engine.parse()).done);
    expect(await engine.page({ of: 'output', from: 0, count: 10 })).toEqual({
      of: 'output',
      from: 0,
      lines: ['{"n":1}', '{"n":2}'],
      cut: [],
      total: 2,
    });
    expect(fake.open).toBe(0);
    await engine.close();
    expect(fake.files.size).toBe(0);
  });
});

describe('a store that is slow to write', () => {
  it('still leaves half of each slice to parsing when a write takes longer than a slice', async () => {
    // Each append costs 15 ms however few lines it gets, as opening a sync
    // access handle can in a browser: more than a whole 10 ms slice.
    const slow = createMemoryOutput();
    const engine = createTsEngine({
      openOutput: async () => ({
        ...slow,
        get total() {
          return slow.total;
        },
        async append(more) {
          const until = performance.now() + 15;
          while (performance.now() < until);
          await slow.append(more);
        },
      }),
    });
    const text = Array.from({ length: 1_000_000 }, (_, i) => JSON.stringify({ i })).join('\n');
    await engine.open({ id: 'f', name: 'f.ndjson', blob: new Blob([text]) });
    const perSlice: number[] = [];
    let lines = 0;
    for (let n = 0; n < 25; n += 1) {
      const step = await engine.parse();
      expect(step.done).toBe(false);
      perSlice.push(step.progress.lines - lines);
      lines = step.progress.lines;
    }
    // Late slices parse at about the rate of the first ones, whatever the
    // machine; slices that shrank would be down to a batch or two of 16 lines.
    const first = Math.max(...perSlice.slice(0, 5));
    const late = perSlice.slice(20).toSorted((a, b) => a - b)[2] ?? 0;
    expect(late).toBeGreaterThan(first / 8);
  });
});

describe('the engine past its memory cap', () => {
  const text = Array.from({ length: 50 }, (_, i) => JSON.stringify({ id: `id-${i}` })).join('\n');
  const file = { id: 'f', name: 'f.ndjson', blob: new Blob([text]) };

  it.each([
    ['lines', {}],
    ['groups', { groupBy: ['id'], aggregate: { count: { fn: 'count' as const } } }],
  ])('drops the output %s and still parses the file', async (_, plan) => {
    const engine = createTsEngine({ memoryMaxBytes: 200 });
    engine.query(plan);
    await engine.open(file);
    let last;
    do last = await engine.parse();
    while (!last.done);
    expect(last.stats.records).toBe(50);
    expect(await engine.page({ of: 'output', from: 0, count: 10 })).toMatchObject({
      lines: [],
      total: 0,
    });
    expect((await engine.page({ of: 'input', from: 0, count: 100 })).total).toBe(50);
  });
});
