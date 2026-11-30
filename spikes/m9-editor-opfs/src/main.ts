import { createKernel } from '@isoloop/host';
import workers from 'virtual:isoloop/workers';
import list, { cmd, fileOpened, fileOpenedDisk, page, progress } from './contracts';
import contractsUrl from './contracts?isolate';
import engineUrl from './engine?isolate';
import genUrl from './generator?isolate';

const status = document.getElementById('status')!;
const input = document.getElementById('file') as HTMLInputElement;

const kernel = createKernel({
  contracts: { url: contractsUrl, list },
  workers,
  routing: false,
  // Reads of 200 MB in one loop are measured without yielding, so allow long tasks.
  heartbeat: { killAfterMs: 120_000 },
});

const events: string[] = [];
kernel.on('isolate:crash', (e) => events.push(`crash ${e.id}: ${e.reason} ${e.message}`));
kernel.on('bus:durability_degraded', (e) => events.push(`durability_degraded ${e.reason}`));

kernel.spawn({
  id: 'engine',
  src: engineUrl,
  grants: { subscribe: ['file.opened.v1', 'spike.cmd.v1', 'results.page.v1'], publish: ['parse.progress.v1'] },
});
kernel.spawn({ id: 'gen', src: genUrl, grants: { subscribe: ['spike.cmd.v1'] } });

let ready = 0;
kernel.on('isolate:ready', () => {
  if (++ready === 2) status.textContent = 'ready';
});

const req = (to: 'engine' | 'gen', op: string, args: Record<string, unknown> = {}) =>
  kernel.request(cmd, { to, op, args }, { timeoutMs: 600_000 });

async function editorDir(): Promise<FileSystemDirectoryHandle> {
  return (await navigator.storage.getDirectory()).getDirectoryHandle('editor', { create: true });
}

const file = (): File => {
  const f = input.files?.[0];
  if (!f) throw new Error('no file chosen');
  return f;
};

/** Main-thread write of the chosen file to OPFS with createWritable. */
async function writeMain(path: string, how: 'write' | 'pipe'): Promise<unknown> {
  const f = file();
  const t0 = performance.now();
  const fh = await (await editorDir()).getFileHandle(path, { create: true });
  if (!('createWritable' in fh)) return { error: 'no createWritable' };
  try {
    const w = await (fh as unknown as { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
    if (how === 'write') {
      await w.write(f);
      await w.close();
    } else await f.stream().pipeTo(w);
  } catch (e) {
    return { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
  const ms = performance.now() - t0;
  return { ms, bytes: f.size, mbps: f.size / 1048576 / (ms / 1000) };
}

/** Hands the chosen file to the engine on the bus. */
async function publishFile(): Promise<unknown> {
  const f = file();
  const id = `f${Date.now()}`;
  const t0 = performance.now();
  try {
    await kernel.publish(fileOpened, { id, name: f.name, size: f.size, file: f });
  } catch (e) {
    return { error: e instanceof Error ? `${(e as { code?: string }).code ?? e.name}: ${e.message}` : String(e) };
  }
  const publishMs = performance.now() - t0;
  let info: { id?: string } | null = null;
  for (let i = 0; i < 100; i++) {
    info = (await req('engine', 'fileInfo')) as { id?: string } | null;
    if (info?.id === id) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  return { publishMs, deliveredMs: performance.now() - t0, info };
}

async function publishDisk(): Promise<unknown> {
  try {
    await kernel.publish(fileOpenedDisk, { id: 'd1', file: file() });
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? `${(e as { code?: string }).code ?? e.name}: ${e.message}` : String(e) };
  }
}

/** Page reads while the engine parses: latency per reply, and how the main thread fares. */
async function pageLatency(path: string, sliceMs: number, everyMs = 0): Promise<unknown> {
  let lines = 0;
  let done = false;
  const stop = kernel.subscribe(progress, (r) => {
    lines = r.value.lines;
    done = r.value.done;
  });
  // Main-thread responsiveness: a 10 ms interval and its worst lateness, plus long tasks.
  const long: number[] = [];
  let po: PerformanceObserver | undefined;
  try {
    po = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(e.duration)));
    po.observe({ type: 'longtask', buffered: false });
  } catch {
    po = undefined;
  }
  let lastTick = performance.now();
  let worstLate = 0;
  const iv = setInterval(() => {
    const now = performance.now();
    worstLate = Math.max(worstLate, now - lastTick - 10);
    lastTick = now;
  }, 10);
  const lat: number[] = [];
  const serve: number[] = [];
  const sizes: number[] = [];
  let errors = 0;
  const t0 = performance.now();
  await req('engine', 'parse', { path, sliceMs, chunk: 1 << 20 });
  while (!done && performance.now() - t0 < 300_000) {
    if (lines > 600) {
      const from = Math.floor(Math.random() * (lines - 600));
      const s = performance.now();
      try {
        const r = await kernel.request(page, { from, count: 500 }, { timeoutMs: 30_000 });
        lat.push(performance.now() - s);
        serve.push(r.serveMs);
        sizes.push(r.lines.reduce((a, l) => a + l.length, 0));
      } catch {
        errors++;
      }
    }
    await new Promise((r) => setTimeout(r, everyMs));
  }
  const parseMs = performance.now() - t0;
  // The same reads once the parse is over, for comparison.
  const idle: number[] = [];
  for (let i = 0; i < 20; i++) {
    const s = performance.now();
    await kernel.request(page, { from: Math.floor(Math.random() * (lines - 600)), count: 500 });
    idle.push(performance.now() - s);
  }
  clearInterval(iv);
  po?.disconnect();
  stop();
  const st = await req('engine', 'status');
  const q = (a: number[], p: number) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null;
  };
  return {
    parseMs,
    status: st,
    reads: lat.length,
    errors,
    p50: q(lat, 0.5),
    p95: q(lat, 0.95),
    max: q(lat, 1),
    serveP50: q(serve, 0.5),
    chars: q(sizes, 0.5),
    idleP50: q(idle, 0.5),
    idleP95: q(idle, 0.95),
    worstLateMs: worstLate,
    longTasks: po ? long.length : 'unsupported',
    longestTaskMs: long.length ? Math.max(...long) : 0,
  };
}

async function clear(): Promise<void> {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry('editor', { recursive: true }).catch(() => {});
}

async function rm(path: string): Promise<unknown> {
  await (await editorDir()).removeEntry(path).catch(() => {});
  return { removed: path };
}

async function storage(): Promise<unknown> {
  const e = await navigator.storage.estimate();
  return { usage: e.usage, quota: e.quota, persisted: await navigator.storage.persisted?.() };
}

Object.assign(window, { spike: { req, rm, writeMain, publishFile, publishDisk, pageLatency, clear, storage, events, kernel } });
