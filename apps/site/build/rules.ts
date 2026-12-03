// The rules board at /rules/ (isoloop/isoloop ADR 0026, amended 2026-12-03): Archeion
// builds one self-contained page from the registry at the pin, so the board shows
// what holds in the release the docs describe. It's written next to Vite's output
// once the bundle is closed, and scripts/assemble-site.sh copies it with the rest.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { libraryDir } from './library.ts';

/** Where the board is served. */
export const RULES_BASE = '/rules/';

/** The archeion CLI of the installed `@sabbz/archeion`. */
function archeionCli(): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve('@sabbz/archeion/package.json')), 'bin', 'archeion.js');
}

/** Builds the board from the registry at the pin into `outDir`. */
export function buildRules(siteDir: string, outDir: string): void {
  const root = join(libraryDir(siteDir), '.archeion');
  execFileSync(
    process.execPath,
    [archeionCli(), 'build', '--root', root, '--out', outDir, '--base', RULES_BASE],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
}

/** Writes the board into the build's `rules/` folder after the bundle closes. */
export function rules(siteDir: string): Plugin {
  let outDir = '';
  return {
    name: 'site-rules',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir, 'rules');
    },
    closeBundle() {
      buildRules(siteDir, outDir);
    },
  };
}
