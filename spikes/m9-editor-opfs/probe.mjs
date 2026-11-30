// Runs every check on each engine and prints JSON. Needs `vite preview` on 5190 and data/ from gen.mjs.
import { chromium, firefox, webkit } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const engines = { chromium, firefox, webkit };
const only = process.env.ENGINES?.split(',') ?? Object.keys(engines);
const rounds = Number(process.env.ROUNDS ?? 1);
const sizes = (process.env.SIZES ?? '60,200').split(',').map(Number);
const step = (name, fn) => { const t = Date.now(); return fn().then((v) => (console.error(`step ${name} ${Date.now() - t} ms ${JSON.stringify(v).slice(0, 160)}`), v), (e) => { console.error(`step ${name} FAILED ${Date.now() - t} ms ${String(e.message ?? e).slice(0, 160)}`); throw e; }).then((v) => [name, v], (e) => [name, { error: String(e.message ?? e).split('\n')[0].slice(0, 200) }]); };
const all = [];
for (const name of only) {
  for (let round = 0; round < rounds; round++) {
    // Persistent: WebKit's ephemeral contexts have no OPFS (opfs-check.mjs).
    const ctx = await engines[name].launchPersistentContext(mkdtempSync(join(tmpdir(), 'm9s2-')));
    const browser = ctx.browser() ?? { version: () => 'unknown' };
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    const msgs = [];
    page.on('console', (m) => m.type() === 'error' && msgs.push(m.text().slice(0, 200)));
    page.on('pageerror', (e) => msgs.push('pageerror: ' + e.message.slice(0, 200)));
    page.setDefaultTimeout(600_000);
    await page.goto('http://localhost:5190/');
    await page.waitForFunction(() => document.getElementById('status')?.textContent === 'ready', null, { timeout: 30_000 });
    const out = { engine: name, version: await page.evaluate(() => navigator.userAgent), round };
    const ev = (fn, arg) => page.evaluate(fn, arg);
    out.clear = (await step('clear', () => ev(() => window.spike.clear())))[1];
    for (const mb of sizes) {
      await step('clear', () => ev(() => window.spike.clear()));
      await page.setInputFiles('#file', `data/log-${mb}.ndjson`);
      const r = {};
      for (const [k, f] of [
        ['writeMain', () => ev((p) => window.spike.writeMain(p, 'write'), `drop-${mb}.ndjson`)],
        ['writeMainPipe', () => ev((p) => window.spike.writeMain(p, 'pipe'), `drop-pipe-${mb}.ndjson`)],
        ['rmPipe', () => ev((p) => window.spike.rm(p), `drop-pipe-${mb}.ndjson`)],
        ['publishFile', () => ev(() => window.spike.publishFile())],
        ['readBlob1M', () => ev(() => window.spike.req('engine', 'readBlob', { chunk: 1 << 20 }))],
        ['copyToOpfs', () => ev((p) => window.spike.req('engine', 'copyToOpfs', { path: p, chunk: 1 << 20 }), `copy-${mb}.ndjson`)],
        ['rmCopy', () => ev((p) => window.spike.rm(p), `copy-${mb}.ndjson`)],
        ['gen', () => ev((a) => window.spike.req('gen', 'gen', a), { path: `gen-${mb}.ndjson`, mb, seed: 7 })],
        ['readSync256K', () => ev((p) => window.spike.req('engine', 'readSync', { path: p, chunk: 1 << 18 }), `gen-${mb}.ndjson`)],
        ['readSync1M', () => ev((p) => window.spike.req('engine', 'readSync', { path: p, chunk: 1 << 20 }), `gen-${mb}.ndjson`)],
        ['readSync4M', () => ev((p) => window.spike.req('engine', 'readSync', { path: p, chunk: 1 << 22 }), `gen-${mb}.ndjson`)],
        ['readSyncDrop1M', () => ev((p) => window.spike.req('engine', 'readSync', { path: p, chunk: 1 << 20 }), `drop-${mb}.ndjson`)],
        ['pages10', () => ev((p) => window.spike.pageLatency(p, 10), `gen-${mb}.ndjson`)],
        ['pages100', () => ev((p) => window.spike.pageLatency(p, 100), `gen-${mb}.ndjson`)],
      ]) {
        const [, v] = await step(k, f);
        r[k] = v;
      }
      out[`mb${mb}`] = r;
    }
    // A second tab: the first tab's engine still holds its parse handle on gen-<first size>.
    {
      const p2 = await ctx.newPage();
      p2.setDefaultTimeout(120_000);
      await p2.goto('http://localhost:5190/');
      await p2.waitForFunction(() => document.getElementById('status')?.textContent === 'ready', null, { timeout: 30_000 });
      const held = `gen-${sizes[sizes.length - 1]}.ndjson`;
      out.secondTab = {
        sameFile: (await step('t2same', () => p2.evaluate((p) => window.spike.req('engine', 'readSync', { path: p, chunk: 1 << 20 }), held)))[1],
        otherFile: (await step('t2other', () => p2.evaluate((p) => window.spike.req('engine', 'readSync', { path: p, chunk: 1 << 20 }), `drop-${sizes[0]}.ndjson`)))[1],
        events: await p2.evaluate(() => window.spike.events),
      };
      await p2.close();
    }
    await page.setInputFiles('#file', `data/log-${sizes[0]}.ndjson`);
    out.disk = (await step('disk', () => ev(() => window.spike.publishDisk())))[1];
    out.storage = (await step('storage', () => ev(() => window.spike.storage())))[1];
    out.events = await ev(() => window.spike.events);
    out.msgs = msgs.slice(0, 8);
    all.push(out);
    console.error(JSON.stringify(out));
    await ctx.close();
  }
}
console.log(JSON.stringify(all, null, 1));
