// Serves the editor in dev and E2E: each remote's built files on its own port,
// as another team's origin would, with CORS; then the shell with Vite, whose
// dev and preview servers send the CSP header (vite.config.ts).
//
//   node scripts/serve.ts dev       the remotes, and the shell's dev server
//   node scripts/serve.ts preview   the remotes, and the built shell
//
// The remotes must be built first (`pnpm build` does both).
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORTS } from '../src/remotes.ts';

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'preview') {
  console.error('usage: node scripts/serve.ts dev|preview');
  process.exit(2);
}

// The shell, and its development build in E2E (playwright.config.ts).
const shellOrigins = new Set([PORTS.shell, PORTS.shellDev].map((p) => `http://localhost:${p}`));
const shellOrigin = `http://localhost:${PORTS.shell}`;
const TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.map': 'application/json',
};

/** The request's path, rooted so `..` can't leave it, or `undefined` when it doesn't decode. */
function pathOf(url: string | undefined): string | undefined {
  try {
    return normalize(decodeURIComponent(new URL(url ?? '/', 'http://x').pathname));
  } catch {
    return undefined;
  }
}

function serveRemote(dir: string, port: number): Promise<void> {
  const root = fileURLToPath(new URL(`../../${dir}/dist/`, import.meta.url));
  const server = createServer((req, res) => {
    // Only the shell may read these, as a team's remote would allow its hosts.
    const origin = req.headers.origin;
    res.setHeader(
      'Access-Control-Allow-Origin',
      origin !== undefined && shellOrigins.has(origin) ? origin : shellOrigin,
    );
    res.setHeader('Vary', 'Origin');
    const path = pathOf(req.url);
    if (path === undefined) {
      res.writeHead(400);
      res.end();
      return;
    }
    readFile(join(root, path.replace(/^\/+/, ''))).then(
      (body) => {
        res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
        res.end(body);
      },
      () => {
        res.writeHead(404);
        res.end();
      },
    );
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, 'localhost', () => resolve());
  });
}

await serveRemote('editor', PORTS.editor);
await serveRemote('engine', PORTS.engine);
console.log(
  `editor remote: http://localhost:${PORTS.editor}/, engine remote: http://localhost:${PORTS.engine}/`,
);

const vite = spawn(
  'pnpm',
  ['exec', 'vite', ...(mode === 'preview' ? ['preview'] : []), '--configLoader', 'runner'],
  { stdio: 'inherit', cwd: fileURLToPath(new URL('..', import.meta.url)) },
);
vite.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    vite.kill(signal);
  });
