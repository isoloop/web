import { describe, expect, it } from 'vitest';
import { fileLock, openLock, type Locks } from './locks.ts';
import {
  clearStored,
  listStored,
  outputId,
  spaceMessage,
  sweepOutputs,
  type Directory,
} from './storage.ts';

type Node = { dirs: Map<string, Node>; files: Map<string, number> };
const node = (): Node => ({ dirs: new Map(), files: new Map() });

/** An in-memory OPFS: directories of named files, with a list of names a sync access handle holds. */
function fakeRoot(held: string[] = []) {
  const top = node();
  const wrap = (n: Node): Directory => ({
    async getDirectoryHandle(name, options) {
      let child = n.dirs.get(name);
      if (!child) {
        if (!options?.create) throw new DOMException(name, 'NotFoundError');
        child = node();
        n.dirs.set(name, child);
      }
      return wrap(child);
    },
    async getFileHandle(name) {
      const size = n.files.get(name);
      if (size === undefined) throw new DOMException(name, 'NotFoundError');
      return { getFile: async () => new File([new Uint8Array(size)], name) };
    },
    async removeEntry(name) {
      if (held.includes(name)) throw new DOMException(name, 'NoModificationAllowedError');
      if (!n.files.delete(name)) throw new DOMException(name, 'NotFoundError');
    },
    fileNames: async () => [...n.files.keys()].toSorted(),
  });
  const dir = (...path: string[]): Node => {
    let n = top;
    for (const name of path) {
      let child = n.dirs.get(name);
      if (!child) {
        child = node();
        n.dirs.set(name, child);
      }
      n = child;
    }
    return n;
  };
  return { root: wrap(top), dir };
}

/** Locks some other tab holds, by name. */
function fakeLocks(heldElsewhere: string[]): Locks {
  return {
    hold: async () => () => {},
    async ifFree(name, fn) {
      return heldElsewhere.includes(name) ? false : fn();
    },
  };
}

describe('outputId', () => {
  it('reads the id an output file is named by', () => {
    expect(outputId(`${encodeURIComponent('a/b c')}.ndjson`)).toBe('a/b c');
    expect(outputId('x.txt')).toBeUndefined();
    expect(outputId('.ndjson')).toBeUndefined();
    expect(outputId('%E0%A4%A.ndjson')).toBeUndefined();
  });
});

describe('sweepOutputs', () => {
  it('removes the output of ids no tab holds open, and keeps the rest', async () => {
    const { root, dir } = fakeRoot(['busy.ndjson']);
    const out = dir('editor', 'output');
    for (const name of ['closed.ndjson', 'open.ndjson', 'busy.ndjson', 'notes.txt'])
      out.files.set(name, 10);
    const removed = await sweepOutputs(root, fakeLocks([openLock('open')]));
    expect(removed).toBe(1);
    // `busy` is free but a sync access handle holds it right now: tried again next time.
    expect([...out.files.keys()].toSorted()).toEqual(['busy.ndjson', 'notes.txt', 'open.ndjson']);
  });
});

describe('clearStored', () => {
  it('empties editor/files/ and the unused output, and keeps the files a tab has open', async () => {
    const { root, dir } = fakeRoot();
    const files = dir('editor', 'files');
    files.files.set('a.ndjson', 5);
    files.files.set('b.ndjson', 7);
    const out = dir('editor', 'output');
    out.files.set('old.ndjson', 1);
    out.files.set('live.ndjson', 1);
    const cleared = await clearStored(
      root,
      fakeLocks([fileLock('editor/files/b.ndjson'), openLock('live')]),
    );
    expect(cleared).toEqual({ removed: 2, inUse: ['b.ndjson'] });
    expect([...files.files.keys()]).toEqual(['b.ndjson']);
    expect([...out.files.keys()]).toEqual(['live.ndjson']);
  });
});

describe('listStored', () => {
  it('lists editor/files/ with paths and sizes, a kept file by its own name', async () => {
    const { root, dir } = fakeRoot();
    dir('editor', 'files').files.set('b.ndjson', 7);
    dir('editor', 'files').files.set('a.ndjson', 5);
    const id = '0b7c1f9e-2d4a-4c55-9e0f-3a1b2c3d4e5f';
    dir('editor', 'files').files.set(`kept-${id}-my logs.ndjson`, 9);
    expect(await listStored(root)).toEqual([
      { name: 'a.ndjson', path: 'editor/files/a.ndjson', size: 5 },
      { name: 'b.ndjson', path: 'editor/files/b.ndjson', size: 7 },
      // A kept file by the name it was opened with.
      { name: 'my logs.ndjson', path: `editor/files/kept-${id}-my logs.ndjson`, size: 9 },
    ]);
  });
});

describe('spaceMessage', () => {
  const MIB = 1024 * 1024;
  it('says nothing when the bytes fit, or when the browser gives no estimate', () => {
    expect(spaceMessage(10 * MIB, { quota: 100 * MIB, usage: 90 * MIB })).toBeUndefined();
    expect(spaceMessage(10 * MIB, {})).toBeUndefined();
  });

  it('refuses with the sizes when they don’t', () => {
    expect(spaceMessage(200 * MIB, { quota: 1_000 * MIB, usage: 880 * MIB })).toBe(
      'Not enough storage: this needs 200 MiB, and the browser gives the page 120 MiB more. Clear stored files, or pick a smaller size.',
    );
    expect(spaceMessage(MIB, { quota: MIB, usage: 2 * MIB })).toContain('0.0 MiB more');
  });
});
