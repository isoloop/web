import { isoloop } from '@isoloop/vite';
import { ui } from 'ui/vite';
import { defineConfig, type Plugin } from 'vite';
import { browserCheck } from '../../../shared/browser-check.ts';
import { optInOutput } from '../../../shared/opt-in.ts';
import { indexed, unindexed } from '../../../shared/search.ts';
import { editorCsp } from './csp.ts';
import { COMPARE_DIST, COMPARE_MODE } from './scripts/builds.ts';
import { noIsoloop } from './scripts/no-isoloop.ts';
import { basesFrom, originsOf, PORTS } from './src/remotes.ts';

// The large-file editor's shell (M9, decision 6): React, built with Vite. It
// loads the editor and engine remotes from their own origins, whose CSP
// entries come from the bases the build points at (src/remotes.ts). One code
// base, three builds of the same remotes (decision 8), picked by `--mode`:
//
// | mode             | output                | editor      | engine                        |
// | ---------------- | --------------------- | ----------- | ----------------------------- |
// | (default)        | dist/                 | `?editor=`  | `?engine=` (isolate or main)  |
// | `native`         | dist/native/          | main thread | main thread, writer worker    |
// | `native-workers` | dist/native-workers/  | main thread | a worker of the page's own    |
//
// The native builds have no kernel and no `@isoloop/vite`, so the shell
// carries no Isoloop code: a native build fails when an `@isoloop/*` module
// is in it, its workers' included (scripts/no-isoloop.ts), and
// scripts/check-builds.ts scans the built files after. The Isoloop build goes
// first: it empties dist/.
//
// `--mode compare` is the Isoloop build with the inspection feed opened to the
// comparison (src/compare-feed.ts). It isn't published, and never goes in dist/.
const bases = basesFrom({
  editor: process.env['VITE_EDITOR_REMOTE'],
  engine: process.env['VITE_ENGINE_REMOTE'],
});

type Build = 'isoloop' | 'native' | 'native-workers';
const BUILDS: readonly Build[] = ['isoloop', 'native', 'native-workers'];

/** Each native build's entry, in place of src/main.tsx in index.html. */
const NATIVE_ENTRY = {
  native: './src/native/main.ts',
  'native-workers': './src/native/main-workers.ts',
} as const;

const TITLE = {
  isoloop: 'Large-file editor',
  native: 'Large-file editor (Native)',
  'native-workers': 'Large-file editor (Native + worker)',
} as const;

/** The Isoloop build is the page in search; the native ones, which it's compared with, say noindex. */
const meta = (build: Build) =>
  build === 'isoloop'
    ? indexed(
        TITLE.isoloop,
        'Open or generate a large NDJSON log, then query and scroll it while it parses. Block or crash the editor or the engine, and compare three builds.',
        '/examples/editor/',
      )
    : unindexed(TITLE[build]);

/** Points index.html at a native build's entry. */
const nativeEntry = (build: Exclude<Build, 'isoloop'>): Plugin => ({
  name: 'editor-native-entry',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace('./src/main.tsx', NATIVE_ENTRY[build]),
  },
});

export default defineConfig(({ mode }) => {
  const build: Build = BUILDS.find((b) => b === mode) ?? 'isoloop';
  return {
    oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
    plugins: [
      // Both native builds start a worker: the writer, or the engine's own.
      browserCheck(build === 'isoloop' ? 'isoloop' : 'native-workers'),
      ...(build === 'isoloop'
        ? [isoloop({ csp: editorCsp(originsOf(bases)) })]
        : [nativeEntry(build), noIsoloop()]),
      // The thin bar back to the site, fixed dark, as on the dashboards (ADR 0003, decision 7).
      ui({ bar: true, meta: () => meta(build) }),
    ],
    base: './',
    worker: { format: 'es', plugins: () => (build === 'isoloop' ? [] : [noIsoloop()]) },
    build: {
      target: 'esnext',
      outDir: mode === COMPARE_MODE ? COMPARE_DIST : build === 'isoloop' ? 'dist' : `dist/${build}`,
      emptyOutDir: true,
      // The devtools panel, loaded only with `?devtools=1`, as `opt-in-*`, as on the dashboards.
      rolldownOptions: { output: optInOutput },
    },
    server: { port: PORTS.shell, strictPort: true },
    preview: { port: PORTS.shell, strictPort: true },
  };
});
