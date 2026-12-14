import { describe, expect, it } from 'vitest';
import { fileLock, openLock, type Locks } from './locks.ts';
import {
  clearStored,
  isStoredAt,
  listStored,
  outputId,
  removeKeepPart,
  sweepParts,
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

describe('isStoredAt', () => {
  it('says whether a stored file is there now', async () => {
    const { root, dir } = fakeRoot();
    dir('editor', 'files').files.set('a.ndjson', 3);
    expect(await isStoredAt(root, 'editor/files/a.ndjson')).toBe(true);
    expect(await isStoredAt(root, 'editor/files/b.ndjson')).toBe(false);
    expect(await isStoredAt(root, 'editor/gone/a.ndjson')).toBe(false);
    expect(await isStoredAt(root, '')).toBe(false);
  });
});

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

const ID1 = '0b7c1f9e-2d4a-4c55-9e0f-3a1b2c3d4e5f';
const ID2 = '1c8d2a0f-3e5b-4d66-8f10-4b2c3d4e5f60';

describe('sweepParts', () => {
  it('removes part-written files whose open no tab holds, and keeps one being written', async () => {
    const { root, dir } = fakeRoot();
    const files = dir('editor', 'files');
    files.files.set(`part-${ID1}-logs-200mib-seed1.ndjson`, 8_400_000);
    files.files.set(`part-${ID2}-a.ndjson`, 9_400_000);
    files.files.set('logs-1mib-seed1.ndjson', 1);
    expect(await sweepParts(root, fakeLocks([openLock(ID2)]))).toBe(1);
    expect([...files.files.keys()].toSorted()).toEqual([
      'logs-1mib-seed1.ndjson',
      `part-${ID2}-a.ndjson`,
    ]);
  });
});

describe('sweepParts after a failed generation', () => {
  it('keeps a part a sync access handle holds by default, for the next sweep', async () => {
    const part = `part-${ID1}-logs-1mib-seed1.ndjson`;
    const { root, dir } = fakeRoot([part]);
    dir('editor', 'files').files.set(part, 10);
    expect(await sweepParts(root, fakeLocks([]))).toBe(0);
    expect([...dir('editor', 'files').files.keys()]).toEqual([part]);
  });

  it('removes a part the killed worker still holds once it lets go, when told to try again', async () => {
    const part = `part-${ID1}-logs-1mib-seed1.ndjson`;
    const held = [part];
    const { root, dir } = fakeRoot(held);
    const files = dir('editor', 'files');
    files.files.set(part, 10);
    files.files.set(`part-${ID2}-a.ndjson`, 10);
    // The worker lets go after the first try.
    setTimeout(() => held.pop(), 5);
    expect(await sweepParts(root, fakeLocks([openLock(ID2)]), { tries: 20, retryMs: 10 })).toBe(1);
    expect([...files.files.keys()]).toEqual([`part-${ID2}-a.ndjson`]);
  });

  it('tries a part gone meanwhile once, without waiting out its tries', async () => {
    const part = `part-${ID1}-logs-1mib-seed1.ndjson`;
    let tries = 0;
    // Listed, then removed by another tab before this sweep's try.
    const gone: Directory = {
      getDirectoryHandle: async () => gone,
      async getFileHandle(name) {
        throw new DOMException(name, 'NotFoundError');
      },
      async removeEntry(name) {
        tries += 1;
        throw new DOMException(name, 'NotFoundError');
      },
      fileNames: async () => [part],
    };
    expect(await sweepParts(gone, fakeLocks([]), { tries: 20, retryMs: 1 })).toBe(0);
    expect(tries).toBe(1);
  });

  it('gives up on a part still held after its tries', async () => {
    const part = `part-${ID1}-logs-1mib-seed1.ndjson`;
    const { root, dir } = fakeRoot([part]);
    dir('editor', 'files').files.set(part, 10);
    expect(await sweepParts(root, fakeLocks([]), { tries: 3, retryMs: 1 })).toBe(0);
    expect([...dir('editor', 'files').files.keys()]).toEqual([part]);
  });
});

describe('removeKeepPart', () => {
  it('removes what a failed keep of the open file copied, waiting while a handle holds it', async () => {
    const part = `part-${ID1}-a.ndjson`;
    const held = [part];
    const { root, dir } = fakeRoot(held);
    const files = dir('editor', 'files');
    files.files.set(part, 0);
    files.files.set(`part-${ID2}-a.ndjson`, 0);
    // The dead worker's handle goes after a moment.
    setTimeout(() => held.pop(), 5);
    expect(await removeKeepPart(root, { id: ID1, name: 'a.ndjson' }, 1)).toBe(true);
    expect([...files.files.keys()]).toEqual([`part-${ID2}-a.ndjson`]);
    expect(await removeKeepPart(root, { id: ID1, name: 'a.ndjson' }, 1)).toBe(false);
  });
});

describe('clearStored', () => {
  it('names a kept file it keeps by the name it was opened with, and leaves a part being written', async () => {
    const { root, dir } = fakeRoot();
    const files = dir('editor', 'files');
    const kept = `kept-${ID1}-mine.ndjson`;
    files.files.set(kept, 3);
    files.files.set(`part-${ID2}-logs-1mib-seed1.ndjson`, 3);
    const cleared = await clearStored(
      root,
      fakeLocks([fileLock(`editor/files/${kept}`), openLock(ID2)]),
    );
    expect(cleared).toEqual({ removed: 0, inUse: ['mine.ndjson'] });
    expect(files.files.size).toBe(2);
  });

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
  it('lists editor/files/ with paths and sizes, a kept file by its own name, and no part', async () => {
    const { root, dir } = fakeRoot();
    dir('editor', 'files').files.set(`part-${ID2}-logs-200mib-seed1.ndjson`, 4);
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
