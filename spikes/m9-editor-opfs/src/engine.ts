// The engine: reads files from OPFS or from a `File` handed over the bus, parses
// NDJSON in slices that yield, and answers page requests while it parses.
import { defineIsolate } from '@isoloop/runtime';
import { cmd, fileOpened, page, progress } from './contracts';
import { NL, countNl, sync, yieldTask } from './opfs';

type Args = Record<string, unknown>;

let last: { id: string; name: string; size: number; file?: Blob } | undefined;
// Parse state, kept for page reads.
let ph: FileSystemSyncAccessHandle | undefined;
let starts: Float64Array = new Float64Array(1 << 20);
let nLines = 0;
const stats = new Map<string, number>();
let parsed = { bytes: 0, lines: 0, ms: 0, done: false, errors: 0, slices: 0, maxSliceMs: 0 };

const dec = new TextDecoder();

async function readSync({ path, chunk }: Args): Promise<unknown> {
  const t0 = performance.now();
  const h = await sync(path as string);
  const opened = performance.now() - t0;
  const size = h.getSize();
  const buf = new Uint8Array(chunk as number);
  let at = 0;
  let lines = 0;
  while (at < size) {
    const n = h.read(buf, { at });
    lines += countNl(n === buf.length ? buf : buf.subarray(0, n));
    at += n;
  }
  h.close();
  const ms = performance.now() - t0;
  return { ms, openMs: opened, bytes: size, lines, mbps: size / 1048576 / (ms / 1000) };
}

async function readBlob({ chunk }: Args): Promise<unknown> {
  if (!last?.file) return { error: 'no file received' };
  const f = last.file;
  const t0 = performance.now();
  let at = 0;
  let lines = 0;
  const step = chunk as number;
  while (at < f.size) {
    const b = new Uint8Array(await f.slice(at, at + step).arrayBuffer());
    lines += countNl(b);
    at += b.length;
  }
  const ms = performance.now() - t0;
  return { ms, bytes: f.size, lines, mbps: f.size / 1048576 / (ms / 1000) };
}

async function copyToOpfs({ path, chunk }: Args): Promise<unknown> {
  if (!last?.file) return { error: 'no file received' };
  const f = last.file;
  const t0 = performance.now();
  const h = await sync(path as string, true);
  h.truncate(0);
  let at = 0;
  const step = chunk as number;
  while (at < f.size) {
    const b = new Uint8Array(await f.slice(at, at + step).arrayBuffer());
    at += h.write(b, { at });
  }
  h.flush();
  h.close();
  const ms = performance.now() - t0;
  return { ms, bytes: at, mbps: at / 1048576 / (ms / 1000) };
}

function push(off: number): void {
  if (nLines === starts.length) {
    const next = new Float64Array(starts.length * 2);
    next.set(starts);
    starts = next;
  }
  starts[nLines++] = off;
}

async function parse(publish: (v: { bytes: number; lines: number; ms: number; done: boolean }) => void, { path, sliceMs, chunk }: Args): Promise<void> {
  ph?.close();
  ph = await sync(path as string);
  const size = ph.getSize();
  const step = (chunk as number) ?? 1 << 20;
  const budget = sliceMs as number;
  nLines = 0;
  stats.clear();
  parsed = { bytes: 0, lines: 0, ms: 0, done: false, errors: 0, slices: 0, maxSliceMs: 0 };
  const t0 = performance.now();
  let lastPub = t0;
  let at = 0;
  let carry = '';
  let carryAt = 0;
  push(0);
  const buf = new Uint8Array(step);
  let sliceStart = performance.now();
  while (at < size) {
    const n = ph.read(buf, { at });
    const bytes = buf.subarray(0, n);
    // Record line starts by byte offset, for page reads.
    for (let i = 0; i < n; i++) if (bytes[i] === NL && at + i + 1 < size) push(at + i + 1);
    const text = carry + dec.decode(bytes, { stream: true });
    const parts = text.split('\n');
    carry = parts.pop() ?? '';
    for (const p of parts) {
      try {
        const o = JSON.parse(p) as { level: string; service: string };
        const k = `${o.level}|${o.service}`;
        stats.set(k, (stats.get(k) ?? 0) + 1);
      } catch {
        parsed.errors++;
      }
      parsed.lines++;
    }
    at += n;
    carryAt = at;
    parsed.bytes = at;
    const now = performance.now();
    if (now - sliceStart >= budget) {
      parsed.maxSliceMs = Math.max(parsed.maxSliceMs, now - sliceStart);
      parsed.slices++;
      if (now - lastPub > 100) {
        publish({ bytes: at, lines: parsed.lines, ms: now - t0, done: false });
        lastPub = now;
      }
      await yieldTask();
      sliceStart = performance.now();
    }
  }
  void carryAt;
  if (carry) parsed.lines++;
  parsed.ms = performance.now() - t0;
  parsed.done = true;
  publish({ bytes: at, lines: parsed.lines, ms: parsed.ms, done: true });
}

function readPage(from: number, count: number): string[] {
  if (!ph) return [];
  const avail = Math.max(0, nLines - 1); // the last start may be a line still being read
  const end = Math.min(from + count, avail);
  if (from >= end) return [];
  const a = starts[from];
  const b = starts[end];
  const buf = new Uint8Array(b - a);
  ph.read(buf, { at: a });
  return dec.decode(buf).split('\n').slice(0, end - from);
}

export default defineIsolate({
  start(ctx) {
    ctx.bus.subscribe(fileOpened, (r) => {
      last = r.value;
    });
    ctx.bus.subscribe(page, async (r) => {
      if (!r.req) return;
      const t0 = performance.now();
      const lines = readPage(r.value.from, r.value.count);
      await ctx.bus.reply(r, { from: r.value.from, lines, serveMs: performance.now() - t0 });
    });
    const pub = (v: { bytes: number; lines: number; ms: number; done: boolean }): void => {
      void ctx.bus.publish(progress, v);
    };
    ctx.bus.subscribe(cmd, async (rec) => {
      if (!rec.req || rec.value.to !== 'engine') return;
      const { op, args } = rec.value;
      let out: unknown;
      try {
        if (op === 'readSync') out = await readSync(args);
        else if (op === 'readBlob') out = await readBlob(args);
        else if (op === 'copyToOpfs') out = await copyToOpfs(args);
        else if (op === 'fileInfo')
          out = last
            ? {
                id: last.id,
                isFile: typeof File !== 'undefined' && last.file instanceof File,
                isBlob: last.file instanceof Blob,
                ctor: last.file?.constructor?.name,
                size: last.file?.size,
                name: (last.file as File | undefined)?.name,
              }
            : null;
        else if (op === 'parse') {
          // Detached: the reply says it started; progress and page reads go on meanwhile.
          void parse(pub, args);
          out = { started: true };
        } else if (op === 'status') out = { ...parsed, lineStarts: nLines };
        else out = { error: `unknown op ${op}` };
      } catch (e) {
        out = { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
      }
      await ctx.bus.reply(rec, out);
    });
  },
});
