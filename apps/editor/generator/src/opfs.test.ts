import { describe, expect, it } from 'vitest';
import { writeStaged, type SyncWriter } from './generator.ts';
import {
  generateIn,
  opfsStaging,
  webLocksExclusive,
  type Exclusive,
  type LockRequest,
  type OpfsDirectory,
} from './opfs.ts';

const writer = (): SyncWriter => ({
  write: (buffer) => buffer.length,
  truncate: () => {},
  flush: () => {},
  close: () => {},
});

/**
 * An OPFS directory in memory whose files refuse a sync access handle
 * `heldFor` times, as one a killed worker still holds, with `error`.
 */
function fakeOpfs(
  heldFor: number,
  error = 'NoModificationAllowedError',
  onMove: () => Promise<void> = async () => {},
) {
  const names = new Set<string>();
  const log: string[] = [];
  let refusals = heldFor;
  const dir: OpfsDirectory = {
    async getFileHandle(name, options) {
      if (!names.has(name)) {
        if (!options?.create) throw new DOMException(name, 'NotFoundError');
        names.add(name);
      }
      return {
        async createSyncAccessHandle() {
          log.push(`open ${name}`);
          if (refusals > 0) {
            refusals -= 1;
            throw new DOMException('held', error);
          }
          return writer();
        },
        async move(to: OpfsDirectory, next: string) {
          expect(to).toBe(dir);
          log.push(`move ${name} ${next}`);
          await onMove();
          names.delete(name);
          names.add(next);
        },
      };
    },
    async removeEntry(name) {
      log.push(`remove ${name}`);
      names.delete(name);
    },
  };
  return { dir, names, log };
}

const exclusive: Exclusive = (_name, fn) => fn();
const config = { id: 'abc', name: 'logs-1mib-seed1.ndjson', seed: 1, bytes: 10_000 };

describe('opfsStaging', () => {
  it.each(['NoModificationAllowedError', 'InvalidStateError'])(
    'opens a part a killed worker still holds once it lets go (%s), and writes the file',
    async (error) => {
      const { dir, names, log } = fakeOpfs(2, error);
      const size = await writeStaged(opfsStaging(dir, { exclusive, retry: { waitMs: 1 } }), config);
      expect(size).toBeGreaterThan(0);
      expect(log).toEqual([
        'open part-abc-logs-1mib-seed1.ndjson',
        'open part-abc-logs-1mib-seed1.ndjson',
        'open part-abc-logs-1mib-seed1.ndjson',
        'move part-abc-logs-1mib-seed1.ndjson logs-1mib-seed1.ndjson',
      ]);
      expect([...names]).toEqual(['logs-1mib-seed1.ndjson']);
    },
  );

  it('gives up after its tries, and removes its part', async () => {
    const { dir, names } = fakeOpfs(3);
    await expect(
      writeStaged(opfsStaging(dir, { exclusive, retry: { tries: 3, waitMs: 1 } }), config),
    ).rejects.toThrow('held');
    expect(names.size).toBe(0);
  });

  it('runs the check and the rename in the lock it was given', async () => {
    const { dir } = fakeOpfs(0);
    const held: string[] = [];
    await writeStaged(
      opfsStaging(dir, {
        exclusive: (name, fn) => {
          held.push(name);
          return fn();
        },
      }),
      config,
    );
    expect(held).toEqual(['editor-generate:logs-1mib-seed1.ndjson']);
  });
});

/** Waits a moment, so another caller would run now if nothing held it back. */
const aMoment = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

describe('webLocksExclusive', () => {
  it('asks the lock manager for the name in exclusive mode, and gives back what fn gives', async () => {
    const asked: Array<{ name: string; mode: unknown }> = [];
    const locks: LockRequest = {
      async request(name, options, fn) {
        asked.push({ name, mode: options.mode });
        return fn();
      },
    };
    expect(await webLocksExclusive(locks)('editor-generate:a', async () => 7)).toBe(7);
    expect(asked).toEqual([{ name: 'editor-generate:a', mode: 'exclusive' }]);
  });

  it('runs two callers of one name one after the other, on navigator.locks', async () => {
    const alone = webLocksExclusive();
    const steps: string[] = [];
    const caller = (who: string) =>
      alone('editor-generate:same', async () => {
        steps.push(`${who} in`);
        await aMoment();
        steps.push(`${who} out`);
      });
    await Promise.all([caller('a'), caller('b')]);
    expect(steps).toEqual(['a in', 'a out', 'b in', 'b out']);
  });
});

describe('generateIn', () => {
  it('renames the part holding the finish lock on navigator.locks, exclusive', async () => {
    let heldAtMove: LockInfo[] = [];
    const { dir, names } = fakeOpfs(0, undefined, async () => {
      heldAtMove = (await navigator.locks.query()).held ?? [];
    });
    const made = await generateIn(dir, config);
    expect('path' in made && made.path).toBe('editor/files/logs-1mib-seed1.ndjson');
    expect(made.size).toBeGreaterThan(0);
    expect([...names]).toEqual(['logs-1mib-seed1.ndjson']);
    expect(heldAtMove).toContainEqual(
      expect.objectContaining({
        name: 'editor-generate:logs-1mib-seed1.ndjson',
        mode: 'exclusive',
      }),
    );
  });

  it('opens its part through openHeld', async () => {
    const { dir, names } = fakeOpfs(2);
    await generateIn(dir, config, { retry: { waitMs: 1 } });
    expect([...names]).toEqual(['logs-1mib-seed1.ndjson']);
  });

  it('makes the file in memory without an OPFS directory', async () => {
    const made = await generateIn(undefined, config);
    expect('file' in made && made.file.size).toBe(made.size);
  });
});
