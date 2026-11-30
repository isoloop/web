// A seeded NDJSON log generator that writes straight to OPFS with a sync access handle.
import { defineIsolate } from '@isoloop/runtime';
import { cmd } from './contracts';
import { sync } from './opfs';

const LEVELS = ['debug', 'info', 'info', 'info', 'warn', 'error'];
const SERVICES = ['api', 'auth', 'billing', 'search', 'worker', 'cache'];

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export function line(r: () => number, i: number): string {
  const level = LEVELS[(r() * LEVELS.length) | 0];
  const service = SERVICES[(r() * SERVICES.length) | 0];
  const ms = (r() * 900) | 0;
  return `{"ts":${1764000000000 + i * 7},"level":"${level}","service":"${service}","msg":"request ${i} handled in ${ms} ms","http":{"status":${level === 'error' ? 500 : 200},"path":"/v1/items/${(r() * 1e6) | 0}"},"user":"u${(r() * 5000) | 0}"}\n`;
}

export default defineIsolate({
  start(ctx) {
    ctx.bus.subscribe(cmd, async (rec) => {
      if (!rec.req || rec.value.to !== 'gen') return;
      const { path, mb, seed } = rec.value.args as { path: string; mb: number; seed: number };
      try {
        await ctx.bus.reply(rec, await generate(path, mb, seed));
      } catch (e) {
        await ctx.bus.reply(rec, { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
      }
    });
  },
});

async function generate(path: string, mb: number, seed: number): Promise<unknown> {
  {
      const t0 = performance.now();
      const h = await sync(path, true);
      h.truncate(0);
      const enc = new TextEncoder();
      const target = mb * 1024 * 1024;
      const r = rng(seed);
      let written = 0;
      let i = 0;
      let buf = '';
      while (written < target) {
        buf += line(r, i++);
        if (buf.length >= 1 << 20) {
          written += h.write(enc.encode(buf), { at: written });
          buf = '';
        }
      }
      if (buf) written += h.write(enc.encode(buf), { at: written });
      h.flush();
      h.close();
      return { ms: performance.now() - t0, bytes: written, lines: i };
  }
}
