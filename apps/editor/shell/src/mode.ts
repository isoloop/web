// Where each remote runs, set by URL parameters and a reload (decision 14):
// `?editor=main` or `?editor=isolate`, the same for `engine`. The default is
// an isolate for both. Anything else is ignored, so a typo gives the default.
import type { RemoteName } from './remotes.ts';

export type Mode = 'main' | 'isolate';
export type Modes = Readonly<Record<RemoteName, Mode>>;

const read = (v: string | null): Mode => (v === 'main' ? 'main' : 'isolate');

export const modesFrom = (params: URLSearchParams): Modes => ({
  editor: read(params.get('editor')),
  engine: read(params.get('engine')),
});

/** Each remote's pool when it runs as an isolate: one per remote (decision 14). */
export const POOLS: Readonly<Record<RemoteName, string>> = { editor: 'editor', engine: 'engine' };
