// The threads each build starts besides the main thread (decision 99). The
// start-up code reads its names: the parts' pools (src/parts.ts), the
// generator isolate's id (src/files.ts) and the native builds' workers
// (src/writer.ts, src/native/main-workers.ts). The architecture diagrams'
// test (src/architecture.test.ts) checks each diagram's thread and
// pool counts against it. It imports no `@isoloop/*` code, so the native
// entries can read it.
import { POOLS } from './mode.ts';

export type Build = 'isoloop' | 'native' | 'native-workers';

/** What a build runs off the main thread. */
export interface BuildThreads {
  /** Pools by name, one thread each, with the parts as isolates (decision 14). */
  readonly pools: Readonly<Record<string, string>>;
  /** Isolates on a worker of their own, by the start of their ids. */
  readonly own: readonly string[];
  /** Plain workers the page starts itself, by their `name`. */
  readonly workers: Readonly<Record<string, string>>;
  /** Whether the kernel's bus worker runs. */
  readonly bus: boolean;
}

/** The generator isolate's id, before its number (`generator-1`, …): one at a time, on its own worker, while it writes. */
export const GENERATOR_ID = 'generator';

export const THREADS = {
  /**
   * The default Isoloop build: the editor and the engine each in a pool of
   * its own, the generator on a worker of its own while it writes, and the
   * bus worker. `?editor=main` and `?engine=main` move a part to the main
   * thread, and the second starts the native build's writer worker; those
   * layouts aren't counted here (decision 99).
   */
  isoloop: { pools: POOLS, own: [GENERATOR_ID], workers: {}, bus: true },
  /** Native: the writer worker the main-thread engine writes its output through (decision 80). */
  native: { pools: {}, own: [], workers: { writer: 'engine-writer' }, bus: false },
  /** Native + worker: the engine's own hand-written worker (decision 8). */
  'native-workers': { pools: {}, own: [], workers: { engine: 'engine' }, bus: false },
} as const satisfies Record<Build, BuildThreads>;

/** The threads a build's default layout starts besides the main thread and the bus worker, with the generator writing. The devtools panel's worker isn't counted. */
export const threadsOf = (build: Build): number => {
  const t: BuildThreads = THREADS[build];
  return Object.keys(t.pools).length + t.own.length + Object.keys(t.workers).length;
};
