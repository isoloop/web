// What each remote's isolate may publish and read (decision 10's table). The
// engine answers `results.page` and `file.keep` requests, so it subscribes to
// them; the editor asks for pages, so it publishes them. The shell asks
// `file.keep` from the kernel, which needs no grant. The editor reads back the
// `query` it published, to fill its box after a restart (isoloop/web#539). Both
// read `part.block`, which the shell publishes from the kernel (decision 95).

/** The part of `@isoloop/host`'s grants the editor uses. */
export type Grants = { publish: string[]; subscribe: string[] };

export const ENGINE_GRANTS: Grants = {
  publish: ['parse.progress.v1', 'parse.stats.v1', 'parse.errors.v1', 'parse.checkpoint.v1'],
  subscribe: [
    'file.opened.v1',
    'file.keep.v1',
    'query.v1',
    'parse.checkpoint.v1',
    'results.page.v1',
    'part.block.v1',
  ],
};

export const EDITOR_GRANTS: Grants = {
  publish: ['query.v1', 'results.page.v1'],
  subscribe: [
    'query.v1',
    'parse.progress.v1',
    'parse.stats.v1',
    'parse.errors.v1',
    'part.block.v1',
  ],
};
