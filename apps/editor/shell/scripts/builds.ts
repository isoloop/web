// What scripts/check-builds.ts looks for in the built files, apart from the
// files themselves, and where the comparison's own build goes.
import { FEED } from '../src/compare-feed.ts';

/** The mode of the comparison's build (vite.config.ts). */
export const COMPARE_MODE = 'compare';

/**
 * Where that build goes: under node_modules, out of git, lint and `dist/`,
 * which is what the site is assembled from (scripts/assemble-site.sh).
 */
export const COMPARE_DIST = 'node_modules/.compare-dist';

/** A built file's name and text. */
export type Built = readonly [name: string, text: string];

/** `<file>: <marker>` for each marker found in each file. */
export const found = (files: readonly Built[], markers: readonly string[]): string[] =>
  files.flatMap(([name, text]) =>
    markers.filter((m) => text.includes(m)).map((m) => `${name}: ${m}`),
  );

/** Where the files open the inspection feed: nowhere, in a published build. */
export const feedOpenings = (files: readonly Built[]): string[] => found(files, [FEED]);
