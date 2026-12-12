import { describe, expect, it, vi } from 'vitest';
import type { Files } from './files.ts';
import type { Locks } from './locks.ts';
import { AFTER_FAILURE, generateLogs, keptText } from './OpenFiles.tsx';
import type { Directory } from './storage.ts';

describe('keptText', () => {
  it('says what each file.keep answer means', () => {
    expect(keptText({ path: 'editor/files/x' })).toMatch(/^Kept/);
    expect(keptText({ refused: 'no_space' })).toMatch(/^Not enough storage/);
    expect(keptText({ refused: 'no_opfs' })).toMatch(/no storage/);
    expect(keptText({ refused: 'not_open' })).toMatch(/no longer open/);
    expect(keptText({ refused: 'failed' })).toBe(
      "The file couldn't be kept. If its name is very long or has unusual characters, rename it and try again.",
    );
  });
});

/** `editor/files/` in memory, under a root; `held` names files a sync access handle holds. */
function fakeFiles(names: string[], held: string[]) {
  const files = new Set(names);
  const dir: Directory = {
    getDirectoryHandle: async () => dir,
    async getFileHandle(name) {
      if (!files.has(name)) throw new DOMException(name, 'NotFoundError');
      return { getFile: async () => new File([], name) };
    },
    async removeEntry(name) {
      if (held.includes(name)) throw new DOMException(name, 'NoModificationAllowedError');
      if (!files.delete(name)) throw new DOMException(name, 'NotFoundError');
    },
    fileNames: async () => [...files].toSorted(),
  };
  return { dir, files };
}

const freeLocks: Locks = { hold: async () => () => {}, ifFree: async (_name, fn) => fn() };

describe('generateLogs', () => {
  it('after a failed generation, removes the part the killed worker held once it lets go', async () => {
    const part = 'part-0b7c1f9e-2d4a-4c55-9e0f-3a1b2c3d4e5f-logs-1mib-seed1.ndjson';
    const held = [part];
    const { dir, files } = fakeFiles([part], held);
    const failing: Files = {
      openFile: async () => {},
      openStored: async () => {},
      keep: async () => undefined,
      async generate() {
        // The worker lets go a moment after the failure.
        setTimeout(() => held.pop(), 10);
        throw new Error('isolate generator-1 failed');
      },
    };
    await expect(
      generateLogs({ files: failing, root: dir, locks: freeLocks }, 1, 1),
    ).rejects.toThrow("The generator didn't finish: isolate generator-1 failed");
    await vi.waitFor(() => expect([...files]).toEqual([]), { timeout: 2_000 });
  });

  it('says the generator failed before the sweep of a part still held ends', async () => {
    const part = 'part-0b7c1f9e-2d4a-4c55-9e0f-3a1b2c3d4e5f-logs-1mib-seed1.ndjson';
    // Never let go of.
    const { dir, files } = fakeFiles([part], [part]);
    let sweeping: 'not yet' | 'started' | 'ended' = 'not yet';
    const locks: Locks = {
      hold: async () => () => {},
      async ifFree(_name, fn) {
        sweeping = 'started';
        const out = await fn();
        sweeping = 'ended';
        return out;
      },
    };
    const failing: Files = {
      openFile: async () => {},
      openStored: async () => {},
      keep: async () => undefined,
      generate: async () => {
        throw new Error('isolate generator-1 failed');
      },
    };
    await expect(
      generateLogs({ files: failing, root: dir, locks }, 1, 1, { tries: 5, retryMs: 50 }),
    ).rejects.toThrow("The generator didn't finish");
    // The sweep tries for 200 ms, so it is still going once it has begun.
    await vi.waitFor(() => expect(sweeping).not.toBe('not yet'), { interval: 5 });
    expect(sweeping).toBe('started');
    await vi.waitFor(() => expect(sweeping).toBe('ended'));
    expect([...files]).toEqual([part]);
  });

  it('tries a held part for about 5 s', () => {
    expect(AFTER_FAILURE.tries * AFTER_FAILURE.retryMs).toBe(5_000);
  });
});
