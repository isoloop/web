import { describe, expect, it } from 'vitest';
import { writeStaged, type SyncWriter } from './generator.ts';
import { opfsStaging, type Exclusive, type OpfsDirectory } from './opfs.ts';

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
function fakeOpfs(heldFor: number, error = 'NoModificationAllowedError') {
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
