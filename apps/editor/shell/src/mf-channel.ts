/** What the page sends the worker loader with each load: the page's id, and the `mf` scheme's own data. */
export type LoaderData = { page: string; mf: unknown };

/**
 * The BroadcastChannel a page's workers post their `mf:` messages on. Its name
 * holds the page's id, since a BroadcastChannel reaches every tab of the origin.
 */
export const mfChannel = (page: string): string => `editor:mf:${page}`;
