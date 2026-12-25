// After the build: the native shells carry no Isoloop code (decision 8).
// Minified code keeps string literals, so it looks for ones Isoloop carries:
// its packages' names, its render format, route topic and bus worker name, and
// the topic definitions' `~isoloop` key and `isoloop/unchecked` schema id. The
// module graph itself is checked during the build (no-isoloop.ts). The
// remotes are the same in every build and are checked by none of this: what
// a native page loads from them is the README's to say.
//
// No published build opens the inspection feed to the page's scripts either:
// only the comparison's own build does (src/compare-feed.ts), which `check-builds.ts
// compare` checks, so a renamed opening can't pass here unseen.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMPARE_DIST, feedOpenings, found, type Built } from './builds.ts';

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

const read = (list: string[]): Built[] =>
  list.filter((f) => /\.(js|html|css)$/.test(f)).map((f) => [f, readFileSync(f, 'utf8')]);
const scan = (list: string[]): string[] => found(read(list), ISOLOOP);

if (process.argv[2] === 'compare') {
  const opens = feedOpenings(read(files(COMPARE_DIST)));
  if (opens.length === 0) console.error(`${COMPARE_DIST} doesn't open the inspection feed`);
  process.exit(opens.length === 0 ? 1 : 0);
}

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
const opens = feedOpenings(read(files('dist')));
if (opens.length > 0) {
  console.error(
    `dist/ opens the inspection feed, as only the comparison's build may:\n${opens.join('\n')}`,
  );
  failed = true;
} else console.log('dist: no opening onto the inspection feed');
if (failed) process.exit(1);
