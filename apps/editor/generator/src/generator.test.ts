import { MEMORY_MAX_BYTES } from 'editor-contracts';
import { describe, expect, it } from 'vitest';
import {
  bytesOf,
  fitsInMemory,
  generatedName,
  inMemory,
  readConfig,
  SIZES_MIB,
  writeTo,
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
  it('truncates, writes every chunk in order, flushes and closes', () => {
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
    const size = writeTo(handle, { id: 'a', name: 'f', seed: 2, bytes: 3_000_000 });
    expect(size).toBe(at);
    expect(concat(written)).toEqual(concat([...logChunks(2, 3_000_000)]));
    expect(calls[0]).toBe('truncate 0');
    expect(calls.slice(-2)).toEqual(['flush', 'close']);
  });

  it('closes the handle when a write fails', () => {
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
    expect(() => writeTo(handle, { id: 'a', name: 'f', seed: 2, bytes: 10_000 })).toThrow('full');
    expect(closed).toBe(true);
  });
});

describe('inMemory', () => {
  it('makes a File of the same bytes', async () => {
    const made = inMemory({ id: 'a', name: 'f.ndjson', seed: 4, bytes: 100_000 });
    if (!('file' in made)) throw new Error('expected a file');
    expect(new Uint8Array(await made.file.arrayBuffer())).toEqual(
      concat([...logChunks(4, 100_000)]),
    );
    expect(made.size).toBe(made.file.size);
  });

  it('keeps a 60 MiB file within the cap, and refuses one past it', () => {
    const made = inMemory({ id: 'a', name: 'f', seed: 1, bytes: bytesOf(60) });
    expect(made.size).toBeLessThanOrEqual(MEMORY_MAX_BYTES);
    expect(() => inMemory({ id: 'a', name: 'f', seed: 1, bytes: MEMORY_MAX_BYTES + 1 })).toThrow(
      RangeError,
    );
  });
});
