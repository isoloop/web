// What each remote's isolate may publish and read (decision 10's table). The
// engine answers `results.page` requests, so it subscribes to them; the editor
// asks, so it publishes them.

/** The part of `@isoloop/host`'s grants the editor uses. */
export type Grants = { publish: string[]; subscribe: string[] };

export const ENGINE_GRANTS: Grants = {
  publish: ['parse.progress.v1', 'parse.stats.v1', 'parse.errors.v1', 'parse.checkpoint.v1'],
  subscribe: ['file.opened.v1', 'query.v1', 'parse.checkpoint.v1', 'results.page.v1'],
};

export const EDITOR_GRANTS: Grants = {
  publish: ['query.v1', 'results.page.v1'],
  subscribe: ['parse.progress.v1', 'parse.stats.v1', 'parse.errors.v1'],
};
