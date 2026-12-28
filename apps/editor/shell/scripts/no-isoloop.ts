// The native builds carry no Isoloop code (decision 8). This plugin fails a
// build when any module of an `@isoloop/*` package is in its module graph,
// whether or not its code is used, so an import that minifies to nothing
// recognisable is caught too. It runs on the page's build and on each worker's.
import type { Plugin } from 'vite';

/** A module id from an `@isoloop/*` package, as npm or pnpm lays it out. */
const ISOLOOP_MODULE = /[\\/]@isoloop(?:[\\/]|\+)/;

/** The ids among `ids` that come from an `@isoloop/*` package. */
export const isoloopModules = (ids: Iterable<string>): string[] =>
  [...ids].filter((id) => ISOLOOP_MODULE.test(id));

/** Fails the build when an `@isoloop/*` module is in it. */
export const noIsoloop = (): Plugin => ({
  name: 'editor-no-isoloop',
  apply: 'build',
  buildEnd(error) {
    if (error) return;
    const found = isoloopModules(this.getModuleIds());
    if (found.length > 0)
      this.error(`a native build has Isoloop modules in it:\n${found.join('\n')}`);
  },
});
