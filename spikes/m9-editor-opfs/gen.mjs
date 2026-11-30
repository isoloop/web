// Writes data/log-<mb>.ndjson with the same lines the generator isolate makes.
import { mkdirSync, openSync, writeSync, closeSync } from 'node:fs';
const LEVELS = ['debug', 'info', 'info', 'info', 'warn', 'error'];
const SERVICES = ['api', 'auth', 'billing', 'search', 'worker', 'cache'];
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function line(r, i) {
  const level = LEVELS[(r() * LEVELS.length) | 0];
  const service = SERVICES[(r() * SERVICES.length) | 0];
  const ms = (r() * 900) | 0;
  return `{"ts":${1764000000000 + i * 7},"level":"${level}","service":"${service}","msg":"request ${i} handled in ${ms} ms","http":{"status":${level === 'error' ? 500 : 200},"path":"/v1/items/${(r() * 1e6) | 0}"},"user":"u${(r() * 5000) | 0}"}\n`;
}
mkdirSync('data', { recursive: true });
for (const mb of (process.argv[2] ?? '60,200').split(',').map(Number)) {
  const fd = openSync(`data/log-${mb}.ndjson`, 'w');
  const r = rng(7);
  let w = 0, i = 0, buf = '';
  while (w < mb * 1048576) { buf += line(r, i++); if (buf.length >= 1 << 20) { w += writeSync(fd, buf); buf = ''; } }
  if (buf) w += writeSync(fd, buf);
  closeSync(fd);
  console.log(mb, 'MB', w, 'bytes', i, 'lines');
}
