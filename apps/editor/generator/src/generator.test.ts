import { MEMORY_MAX_BYTES } from 'editor-contracts';
import { describe, expect, it } from 'vitest';
import {
  bytesOf,
  finishLock,
  fitsInMemory,
  generatedName,
  inMemory,
  isHeld,
  openHeld,
  readConfig,
  SIZES_MIB,
  writeStaged,
  writeTo,
  type StagingDirectory,
  type SyncWriter,
} from './generator.ts';
import { logChunks } from './logs.ts';

const concat = (chunks: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
};

describe('logChunks', () => {
  it('gives the same bytes for the same seed and size, and others for another seed', () => {
    const a = concat([...logChunks(7, 200_000)]);
    const b = concat([...logChunks(7, 200_000)]);
    const c = concat([...logChunks(8, 200_000)]);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('ends on a whole line, within a line of its size, never past it', () => {
    for (const bytes of [1, 300, 1_000_000]) {
      const all = concat([...logChunks(1, bytes)]);
      expect(all.length).toBeLessThanOrEqual(bytes);
      if (all.length > 0) expect(all.at(-1)).toBe(0x0a);
    }
    const all = concat([...logChunks(1, 1_000_000)]);
    expect(all.length).toBeGreaterThan(1_000_000 - 1_000);
  });

  it('cuts its chunks on line ends, near the chunk size', () => {
    const chunks = [...logChunks(1, 500_000, 64 * 1024)];
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) expect(chunk.at(-1)).toBe(0x0a);
    for (const chunk of chunks.slice(0, -1)) expect(chunk.length).toBeGreaterThanOrEqual(64 * 1024);
  });

  it('writes log records with nested fields, and one line in 10,000 cut short', () => {
    const text = new TextDecoder().decode(concat([...logChunks(3, 4_000_000)]));
    const lines = text.split('\n').slice(0, -1);
    const bad = lines.filter((line) => {
      try {
        JSON.parse(line);
        return false;
      } catch {
        return true;
      }
    });
    expect(bad.length).toBe(Math.floor(lines.length / 10_000));
    const records = lines.filter((l) => !bad.includes(l)).map((l): unknown => JSON.parse(l));
    const first = records[0];
    for (const field of ['ts', 'level', 'service', 'msg'])
      expect(typeof (first instanceof Object ? Reflect.get(first, field) : undefined)).toBe(
        'string',
      );
    expect(records.some((r) => typeof r === 'object' && r !== null && 'http' in r)).toBe(true);
    expect(records.some((r) => typeof r === 'object' && r !== null && 'user' in r)).toBe(true);
  });
});

describe('the sizes', () => {
  it('offers 1, 10, 60 and 200 MiB; up to 60 fit in memory, 200 doesn’t', () => {
    expect(SIZES_MIB).toEqual([1, 10, 60, 200]);
    expect(bytesOf(60)).toBe(MEMORY_MAX_BYTES);
    expect(fitsInMemory(bytesOf(60))).toBe(true);
    expect(fitsInMemory(bytesOf(200))).toBe(false);
    expect(generatedName(60, 1)).toBe('logs-60mib-seed1.ndjson');
  });
});

describe('readConfig', () => {
  it('takes { id, name, seed, bytes }', () => {
    const config = { id: 'a', name: 'f.ndjson', seed: 1, bytes: 10 };
    expect(readConfig(config)).toBe(config);
  });

  it.each([
    null,
    {},
    { id: 'a', name: 'f', seed: 1 },
    { id: 'a', name: 'f', seed: 1.5, bytes: 10 },
    { id: 'a', name: 'f', seed: 1, bytes: 0 },
    { id: 'a', name: 'a/b', seed: 1, bytes: 10 },
  ])('refuses %j', (config) => {
    expect(() => readConfig(config)).toThrow(TypeError);
  });
});

describe('writeTo', () => {
  it('truncates, writes every chunk in order, flushes and closes', async () => {
    const calls: string[] = [];
    const written: Uint8Array[] = [];
    let at = 0;
    const handle: SyncWriter = {
      write(buffer, options) {
        expect(options.at).toBe(at);
        at += buffer.length;
        written.push(buffer.slice());
        calls.push('write');
        return buffer.length;
      },
      truncate: (size) => calls.push(`truncate ${size}`),
      flush: () => calls.push('flush'),
      close: () => calls.push('close'),
    };
    const size = await writeTo(handle, { id: 'a', name: 'f', seed: 2, bytes: 3_000_000 });
    expect(size).toBe(at);
    expect(concat(written)).toEqual(concat([...logChunks(2, 3_000_000)]));
    expect(calls[0]).toBe('truncate 0');
    expect(calls.slice(-2)).toEqual(['flush', 'close']);
  });

  it('gives timers a turn between chunks, so the heartbeat keeps going', async () => {
    let writes = 0;
    const handle: SyncWriter = {
      write: (buffer) => {
        writes += 1;
        return buffer.length;
      },
      truncate: () => {},
      flush: () => {},
      close: () => {},
    };
    let writesWhenTimerRan = -1;
    setTimeout(() => {
      writesWhenTimerRan = writes;
    }, 0);
    await writeTo(handle, { id: 'a', name: 'f', seed: 2, bytes: 5_000_000 });
    expect(writes).toBeGreaterThan(2);
    expect(writesWhenTimerRan).toBeGreaterThan(0);
    expect(writesWhenTimerRan).toBeLessThan(writes);
  });

  it('closes the handle when a write fails', async () => {
    let closed = false;
    const handle: SyncWriter = {
      write: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      truncate: () => {},
      flush: () => {},
      close: () => {
        closed = true;
      },
    };
    await expect(writeTo(handle, { id: 'a', name: 'f', seed: 2, bytes: 10_000 })).rejects.toThrow(
      'full',
    );
    expect(closed).toBe(true);
  });
});

describe('inMemory', () => {
  it('makes a File of the same bytes', async () => {
    const made = await inMemory({ id: 'a', name: 'f.ndjson', seed: 4, bytes: 100_000 });
    if (!('file' in made)) throw new Error('expected a file');
    expect(new Uint8Array(await made.file.arrayBuffer())).toEqual(
      concat([...logChunks(4, 100_000)]),
    );
    expect(made.size).toBe(made.file.size);
  });

  it('keeps a 60 MiB file within the cap, and refuses one past it', async () => {
    const made = await inMemory({ id: 'a', name: 'f', seed: 1, bytes: bytesOf(60) });
    expect(made.size).toBeLessThanOrEqual(MEMORY_MAX_BYTES);
    await expect(
      inMemory({ id: 'a', name: 'f', seed: 1, bytes: MEMORY_MAX_BYTES + 1 }),
    ).rejects.toThrow(RangeError);
  });

  it('gives timers a turn between chunks, so the heartbeat keeps going', async () => {
    let building = true;
    let ticks = 0;
    const tick = (): void => {
      if (!building) return;
      ticks += 1;
      setTimeout(tick, 0);
    };
    setTimeout(tick, 0);
    await inMemory({ id: 'a', name: 'f', seed: 2, bytes: 5 * 1024 * 1024 });
    building = false;
    // Five chunks of 1 MiB: a turn after each.
    expect(ticks).toBeGreaterThanOrEqual(4);
  });
});

/** An open that fails as held `held` times with `name`, then gives `'handle'`. */
const heldFor = (held: number, name = 'NoModificationAllowedError') => {
  let calls = 0;
  const open = async (): Promise<string> => {
    calls += 1;
    if (calls <= held) throw new DOMException('held', name);
    return 'handle';
  };
  return { open, calls: () => calls };
};

describe('openHeld', () => {
  it('tries again while another handle holds the file', async () => {
    const { open, calls } = heldFor(3);
    expect(await openHeld(open, { waitMs: 0 })).toBe('handle');
    expect(calls()).toBe(4);
  });

  it('counts WebKit’s InvalidStateError as held', async () => {
    const { open, calls } = heldFor(2, 'InvalidStateError');
    expect(await openHeld(open, { waitMs: 0 })).toBe('handle');
    expect(calls()).toBe(3);
    expect(isHeld(new DOMException('x', 'InvalidStateError'))).toBe(true);
    expect(isHeld(new DOMException('x', 'NotFoundError'))).toBe(false);
    expect(isHeld(new Error('NoModificationAllowedError'))).toBe(false);
  });

  it('tries 20 times, about 5 s at 250 ms apart, then throws the last error', async () => {
    const { open, calls } = heldFor(20);
    await expect(openHeld(open, { waitMs: 0 })).rejects.toThrow('held');
    expect(calls()).toBe(20);
    // The 20th try is the last: one more held try would have opened it.
    const after = heldFor(19);
    expect(await openHeld(after.open, { waitMs: 0 })).toBe('handle');
    expect(after.calls()).toBe(20);
  });

  it('waits 250 ms between tries by default', async () => {
    const { open } = heldFor(1);
    const started = performance.now();
    await openHeld(open);
    expect(performance.now() - started).toBeGreaterThanOrEqual(240);
  });

  it('throws any other error at once', async () => {
    const { open, calls } = heldFor(5, 'NotFoundError');
    await expect(openHeld(open, { waitMs: 0 })).rejects.toThrow('held');
    expect(calls()).toBe(1);
  });
});

/** One lock at a time, by name, as Web Locks in exclusive mode. */
function fakeExclusive() {
  const tails = new Map<string, Promise<unknown>>();
  const names: string[] = [];
  const exclusive = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    names.push(name);
    const before = tails.get(name) ?? Promise.resolve();
    const run = before.then(fn, fn);
    tails.set(
      name,
      run.catch(() => {}),
    );
    return run;
  };
  return { exclusive, names };
}

/**
 * A staging directory in memory, shared between the tabs that use it;
 * `failAt` makes the write of that many bytes throw, `checked` runs after
 * each `has`, before its answer.
 */
function fakeStaging(
  failAt?: number,
  shared: { files: Map<string, number>; log: string[] } = { files: new Map(), log: [] },
  checked: () => Promise<void> = async () => {},
  exclusive = fakeExclusive().exclusive,
) {
  const { files, log } = shared;
  const dir: StagingDirectory = {
    async open(name) {
      files.set(name, 0);
      log.push(`open ${name}`);
      return {
        write(buffer, { at }) {
          if (failAt !== undefined && at + buffer.length > failAt)
            throw new DOMException('full', 'QuotaExceededError');
          files.set(name, at + buffer.length);
          return buffer.length;
        },
        truncate: (size) => void files.set(name, size),
        flush: () => {},
        close: () => {},
      };
    },
    async has(name) {
      const there = files.has(name);
      await checked();
      return there;
    },
    async remove(name) {
      log.push(`remove ${name}`);
      files.delete(name);
    },
    async rename(from, to) {
      log.push(`rename ${from} ${to}`);
      files.set(to, files.get(from) ?? 0);
      files.delete(from);
    },
    exclusive,
  };
  return { dir, files, log };
}

describe('writeStaged', () => {
  const config = { id: 'abc', name: 'logs-1mib-seed1.ndjson', seed: 1, bytes: 2_000_000 };

  it('writes under the part name, and renames it once whole', async () => {
    const { dir, files, log } = fakeStaging();
    const size = await writeStaged(dir, config);
    expect(log).toEqual([
      'open part-abc-logs-1mib-seed1.ndjson',
      'rename part-abc-logs-1mib-seed1.ndjson logs-1mib-seed1.ndjson',
    ]);
    expect([...files]).toEqual([['logs-1mib-seed1.ndjson', size]]);
  });

  it('never makes the final name when the write fails, and removes its part', async () => {
    const { dir, files, log } = fakeStaging(1_500_000);
    await expect(writeStaged(dir, config)).rejects.toThrow('full');
    expect(files.size).toBe(0);
    expect(log.at(-1)).toBe('remove part-abc-logs-1mib-seed1.ndjson');
  });

  it('keeps a file another tab finished meanwhile, and drops its own part', async () => {
    const { dir, files, log } = fakeStaging();
    const other = { ...config, id: 'def' };
    await writeStaged(dir, other);
    await writeStaged(dir, config);
    expect([...files.keys()]).toEqual(['logs-1mib-seed1.ndjson']);
    expect(log.at(-1)).toBe('remove part-abc-logs-1mib-seed1.ndjson');
    expect(log.filter((l) => l.startsWith('rename'))).toHaveLength(1);
  });
  it('checks and renames under the finish lock of its final name', async () => {
    const { exclusive, names } = fakeExclusive();
    const { dir } = fakeStaging(undefined, undefined, undefined, exclusive);
    await writeStaged(dir, config);
    expect(names).toEqual([finishLock('logs-1mib-seed1.ndjson')]);
    expect(finishLock('logs-1mib-seed1.ndjson')).toBe('editor-generate:logs-1mib-seed1.ndjson');
  });

  it('never replaces the file another tab renamed between its check and its rename', async () => {
    // Two tabs finish the same file at once: each checks, and both checks
    // are done before either answers. Under one lock, the second checks
    // after the first has renamed.
    const shared = { files: new Map<string, number>(), log: [] as string[] };
    const { exclusive } = fakeExclusive();
    let checks = 0;
    let bothChecked!: () => void;
    const barrier = new Promise<void>((resolve) => {
      bothChecked = resolve;
    });
    const checked = async (): Promise<void> => {
      checks += 1;
      if (checks === 2) bothChecked();
      // Waits for a second check, or for a moment when none comes.
      await Promise.race([barrier, new Promise((resolve) => setTimeout(resolve, 50))]);
    };
    const a = fakeStaging(undefined, shared, checked, exclusive);
    const b = fakeStaging(undefined, shared, checked, exclusive);
    await Promise.all([
      writeStaged(a.dir, { ...config, id: 'one' }),
      writeStaged(b.dir, { ...config, id: 'two' }),
    ]);
    expect(shared.log.filter((l) => l.startsWith('rename'))).toHaveLength(1);
    expect(shared.log.filter((l) => l.startsWith('remove'))).toHaveLength(1);
    expect([...shared.files.keys()]).toEqual(['logs-1mib-seed1.ndjson']);
  });
  it('finishes the rename before it lets go of the finish lock', async () => {
    const { dir } = fakeStaging();
    let renamed = false;
    let renamedInLock: boolean | undefined;
    const slow: StagingDirectory = {
      ...dir,
      async rename(from, to) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        await dir.rename(from, to);
        renamed = true;
      },
      async exclusive(name, fn) {
        const out = await dir.exclusive(name, fn);
        renamedInLock = renamed;
        return out;
      },
    };
    await writeStaged(slow, config);
    expect(renamedInLock).toBe(true);
  });
});
