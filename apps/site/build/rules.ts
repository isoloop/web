// The rules board at /rules/ (isoloop/isoloop ADR 0026, amended 2026-12-03): Archeion
// builds one self-contained page from the registry at the pin, so the board shows
// what holds in the release the docs describe. It's written next to Vite's output
// once the bundle is closed, and scripts/assemble-site.sh copies it with the rest.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { libraryDir } from './library.ts';

/** Keeps the board out of search: every page is in the sitemap or says noindex (e2e/search.spec.ts). */
export const NOINDEX = '<meta name="robots" content="noindex" />';

/** The board's page with `NOINDEX` as the first thing in its head; throws if there's no `<head>`. */
export function withNoindex(html: string): string {
  if (!/<head>/.test(html)) throw new Error('the board has no <head> to put noindex in');
  return html.replace(/<head>/, `<head>\n    ${NOINDEX}`);
}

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
  // The one change the site makes to Archeion's page (isoloop/isoloop ADR 0026, amended 2026-12-03).
  const page = join(outDir, 'index.html');
  writeFileSync(page, withNoindex(readFileSync(page, 'utf8')));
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
