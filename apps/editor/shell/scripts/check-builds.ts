// After the build: the native shells carry no Isoloop code (decision 8).
// Minified code keeps string literals, so it looks for ones Isoloop carries:
// its packages' names, its render format, route topic and bus worker name, and
// the topic definitions' `~isoloop` key and `isoloop/unchecked` schema id. The
// module graph itself is checked during the build (no-isoloop.ts). The
// remotes are the same in every build and are checked by none of this: what
// a native page loads from them is the README's to say.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ISOLOOP = [
  '@isoloop/',
  'isoloop-dom@',
  'isoloop.route.',
  'isoloop-bus',
  '~isoloop',
  'isoloop/unchecked',
];
const NATIVE = ['dist/native', 'dist/native-workers'];

const files = (dir: string, skip: readonly string[] = []): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (skip.includes(path)) return [];
    return e.isDirectory() ? files(path, skip) : [path];
  });

const scan = (list: string[]): string[] =>
  list
    .filter((f) => /\.(js|html|css)$/.test(f))
    .flatMap((f) => {
      const text = readFileSync(f, 'utf8');
      return ISOLOOP.filter((m) => text.includes(m)).map((m) => `${f}: ${m}`);
    });

let failed = false;
for (const dir of NATIVE) {
  const hits = scan(files(dir));
  if (hits.length > 0) {
    console.error(`${dir} contains Isoloop code:\n${hits.join('\n')}`);
    failed = true;
  } else console.log(`${dir}: no Isoloop code`);
}
// The check must be able to fail: the Isoloop build has the markers.
if (scan(files('dist', NATIVE)).length === 0) {
  console.error('dist/ (the Isoloop build) has no Isoloop markers: the check would miss it');
  failed = true;
}
if (failed) process.exit(1);
