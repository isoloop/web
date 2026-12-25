// The comparison's opening onto the kernel's inspection feed (comparison/,
// M9 A9): the build made with `--mode compare` puts the page's inspector on
// `globalThis`, so the pass that compares `useWatch` and `useTopic` can read the
// records the bus counted for each. The published build drops the call
// (src/main.tsx) and this file with it, and scripts/check-builds.ts looks for
// the name in its files.
import type { Inspector } from '@isoloop/host';

/** The property's name, which the checks look for in the built files. */
export const FEED = 'compareFeed';

/** Puts `inspector` where the comparison's page script finds it. `@experimental`, as the feed is. */
export function openFeed(inspector: Inspector): void {
  Reflect.set(globalThis, FEED, inspector);
}
