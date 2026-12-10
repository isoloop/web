// Seeded NDJSON logs for the editor's test files (decision 5): timestamps,
// levels, services, messages and nested fields, made a chunk at a time so a
// 200 MiB file never sits in memory whole. The same seed and size always give
// the same bytes. A few lines are cut short, as a crashed writer leaves them,
// so the error list has something to show. The engine's fixtures
// (apps/editor/engine/src/contract/fixtures/generate.ts) are kept apart: their
// bytes are pinned by hashes, and they carry edge cases a demo file doesn't need.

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
const REGIONS = ['eu-west', 'eu-north', 'us-east', 'us-west', 'ap-south'] as const;
const METHODS = ['GET', 'GET', 'GET', 'POST', 'PUT', 'DELETE'] as const;
const PATHS = ['/orders', '/orders/:id', '/login', '/search', '/invoices', '/health'] as const;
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
  'café',
  'naïve',
  '日本語',
  '✓',
] as const;

/** How often a line is cut short. */
const CUT_EVERY = 10_000;

/** Bytes per chunk handed to the writer: 1 MiB. */
export const CHUNK_BYTES = 1024 * 1024;

/**
 * The file's bytes, a chunk of about `chunkBytes` at a time. It holds whole
 * lines only and stops before the line that would take it past `bytes`, so
 * a file never passes its size: the in-memory cap holds for the 60 MiB size.
 */
export function* logChunks(
  seed: number,
  bytes: number,
  chunkBytes = CHUNK_BYTES,
): Generator<Uint8Array<ArrayBuffer>> {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T => {
    const item = items[Math.floor(next() * items.length)];
    if (item === undefined) throw new Error('empty list');
    return item;
  };
  const encoder = new TextEncoder();
  let time = Date.UTC(2026, 10, 30);
  let written = 0;
  let line = 0;
  let parts: Uint8Array[] = [];
  let pending = 0;

  const take = (): Uint8Array<ArrayBuffer> => {
    const out = new Uint8Array(pending);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    parts = [];
    pending = 0;
    return out;
  };

  for (;;) {
    line += 1;
    time += Math.floor(next() * 50);
    const service = pick(SERVICES);
    const record: Record<string, unknown> = {
      ts: new Date(time).toISOString(),
      level: pick(LEVELS),
      service,
      region: pick(REGIONS),
      msg: Array.from({ length: 3 + Math.floor(next() * 8) }, () => pick(WORDS)).join(' '),
    };
    if (service === 'api' || service === 'gateway')
      record['http'] = {
        method: pick(METHODS),
        path: pick(PATHS),
        status: pick(STATUSES),
        ms: Math.floor(next() * 900),
      };
    if (next() < 0.4) record['user'] = { id: `u${Math.floor(next() * 5000)}` };
    let text = JSON.stringify(record);
    if (line % CUT_EVERY === 0) text = text.slice(0, Math.floor(text.length / 2));
    const encoded = encoder.encode(`${text}\n`);
    if (written + encoded.length > bytes) break;
    parts.push(encoded);
    pending += encoded.length;
    written += encoded.length;
    if (pending >= chunkBytes) yield take();
  }
  if (pending > 0) yield take();
}
