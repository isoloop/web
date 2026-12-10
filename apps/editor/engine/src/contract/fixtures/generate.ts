// The suite's fixtures: NDJSON logs made from a seed, so no large file is
// committed. The same seed and size always give the same bytes; expected.json
// holds each file's SHA-256, and the suite checks it before anything else, so
// a change here can't pass unnoticed (run `pnpm fixtures:expected` after a
// deliberate one). The editor's own generator (A6, decision 5) may grow from
// this one.

export interface Fixture {
  name: string;
  seed: number;
  /** The file stops at the first line end at or past this many bytes. */
  bytes: number;
  /**
   * Hundreds of levels, services and top-level keys, some longer than 64 UTF-16
   * code units and some integer-like, so every stats map passes its 256-key
   * cap early in the file, well before the suite's crash at a quarter.
   */
  wide?: boolean;
}

export const FIXTURES: readonly Fixture[] = [
  { name: '1mb', seed: 1, bytes: 1_000_000 },
  { name: '10mb', seed: 10, bytes: 10_000_000 },
  { name: 'wide-1mb', seed: 3, bytes: 1_000_000, wide: true },
];

/** mulberry32: small, fast, and the same on every engine. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LEVELS = ['debug', 'info', 'info', 'info', 'info', 'warn', 'error'] as const;
const SERVICES = ['api', 'auth', 'billing', 'search', 'worker', 'gateway'] as const;
const METHODS = ['GET', 'GET', 'GET', 'POST', 'PUT', 'DELETE'] as const;
const STATUSES = [200, 200, 200, 200, 201, 204, 304, 400, 401, 404, 500, 503] as const;
const WORDS = [
  'request',
  'handled',
  'cache',
  'miss',
  'retry',
  'timeout',
  'user',
  'session',
  'queue',
  'flushed',
  'token',
  'refreshed',
  'index',
  'rebuilt',
  // Two, three and four bytes in UTF-8, so characters fall across 1 MB reads.
  'café',
  'naïve',
  'Ελληνικά',
  '日本語',
  '🚀',
  '✓',
] as const;
const NOT_OBJECTS = ['[1,2,3]', '"just a string"', '42', 'null', 'true'] as const;
// Numbers as a writer might put them, which output must keep as written.
const LOADS = ['1.0', '1.50', '1.5', '0.25', '2.5e3', '2500', '1E-2', '3.000'] as const;
const STATUS_TEXT = ['500.0', '5e2', '5.0E2'] as const;

/** The fixture's bytes. */
export function generate({ seed, bytes, wide = false }: Fixture): Uint8Array<ArrayBuffer> {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T => {
    const item = items[Math.floor(next() * items.length)];
    if (item === undefined) throw new Error('empty list');
    return item;
  };
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  let size = 0;
  let time = Date.UTC(2026, 10, 30);

  while (size < bytes) {
    time += Math.floor(next() * 50);
    const roll = next();
    let text: string;
    if (roll < 0.0015) {
      text = roll < 0.001 ? '' : '   ';
    } else if (roll < 0.0025) {
      text = pick(NOT_OBJECTS);
    } else {
      const service = pick(SERVICES);
      const record: Record<string, unknown> = { ts: new Date(time).toISOString() };
      const levelRoll = next();
      if (levelRoll < 0.005) record['level'] = 3;
      else if (levelRoll > 0.995) {
        // No level at all.
      } else record['level'] = pick(LEVELS);
      // Now and then an object where a group value goes: it groups as null.
      record['service'] = next() < 0.003 ? { name: service } : service;
      const words = 3 + Math.floor(next() * 8);
      record['msg'] = Array.from({ length: words }, () => pick(WORDS)).join(' ');
      if (service === 'api' || service === 'gateway')
        record['http'] = {
          method: pick(METHODS),
          status: pick(STATUSES),
          ms: Math.floor(next() * 900),
        };
      if (next() < 0.4) record['user'] = { id: `u${Math.floor(next() * 5000)}` };
      if (next() < 0.1) record['trace'] = Math.floor(next() * 2 ** 32).toString(16);
      // Only wide fixtures draw more numbers, so the others keep their bytes.
      if (wide) {
        // 64 or 65 UTF-16 code units: the first can be kept, the second never.
        const long = (): string =>
          `${'k'.repeat(60 + Math.floor(next() * 2))}${1000 + Math.floor(next() * 9000)}`;
        if (next() < 0.5)
          record['level'] = next() < 0.05 ? long() : `lvl-${Math.floor(next() * 600)}`;
        if (next() < 0.5)
          record['service'] = next() < 0.05 ? long() : `svc-${Math.floor(next() * 600)}`;
        record[next() < 0.05 ? long() : `f${Math.floor(next() * 900)}`] = Math.floor(next() * 100);
      }
      text = JSON.stringify(record);
      // An integer-like key after the others: Object.keys would list it first.
      if (wide && next() < 0.3) text = `${text.slice(0, -1)},"${Math.floor(next() * 900)}":true}`;
      // Number text JSON.stringify never writes, spliced in as written.
      if (next() < 0.3) text = `${text.slice(0, -1)},"load":${pick(LOADS)}}`;
      if (next() < 0.05)
        text = `${text.slice(0, -1)},"seq":90071992547409${10 + Math.floor(next() * 90)}}`;
      if (text.includes('"status":500,') && next() < 0.5)
        text = text.replace('"status":500,', `"status":${pick(STATUS_TEXT)},`);
      // A record cut short, as a crashed writer leaves it.
      if (next() < 0.0012) text = text.slice(0, Math.floor(text.length / 2));
    }
    const end = next() < 0.02 ? '\r\n' : '\n';
    const encoded = encoder.encode(text + end);
    parts.push(encoded);
    size += encoded.length;
  }

  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Lowercase hex SHA-256, with Web Crypto so it runs in Node and in browsers. */
export async function sha256(data: Uint8Array<ArrayBuffer> | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
