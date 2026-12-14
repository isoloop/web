// The engine in the two native builds (decisions 8 and 68), as the page calls
// it with no kernel: on the main thread in the plain native build, its output
// through the writer worker (decision 80); in a worker of the page's own in
// the native + worker build. Either way it's the engine remote's parse loop,
// and what it sends goes to the page's store (src/native/store.ts).
import type { PageReply, Progress } from 'editor-contracts';
import {
  engineClient,
  type EngineCheckpoint,
  type EngineFile,
  type EngineListener,
  type EnginePlan,
  type EnginePort,
  type EngineState,
  type PageAsk,
} from 'editor-contracts/engine-port';

/** The engine as the native page calls it. */
export interface NativeEngine {
  open(file: EngineFile, from?: EngineCheckpoint): void;
  query(plan: EnginePlan, planId: string): void;
  /** Rejects when the engine didn't start. */
  page(ask: PageAsk): Promise<PageReply>;
  stop(): void;
}

/** The parse loop on the main thread, as the engine remote's `./Engine` gives it. */
type Driver = Pick<NativeEngine, 'open' | 'query' | 'page'> & { stop(): Promise<void> };

/** What the plain native build takes from `./Engine`. */
export type DriveDefaultEngine = (options: {
  writer: () => Worker;
  onState: (state: EngineState) => void;
  onBlocked: (progress: Progress) => void;
}) => Driver;

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The plain native build's engine: the engine remote's `driveDefaultEngine`,
 * on the main thread, once `load` has loaded it. Calls made meanwhile wait
 * for it, in order.
 * @param load Loads `./Engine` with Module Federation's runtime.
 * @param writer Starts the writer worker its output goes through (decision 80).
 */
export function mainThreadEngine(
  load: () => Promise<{ driveDefaultEngine?: DriveDefaultEngine }>,
  writer: () => Worker,
  listener: EngineListener,
): NativeEngine {
  let stopped = false;
  const loading = load().then(({ driveDefaultEngine }) => {
    // A replacement engine at the same address may not have it.
    if (typeof driveDefaultEngine !== 'function')
      throw new Error('the engine remote has no driveDefaultEngine on ./Engine');
    const driver = driveDefaultEngine({
      writer,
      onState: (state) => listener.state(state),
      onBlocked: (progress) => listener.blocked(progress),
    });
    if (stopped) void driver.stop();
    else listener.started();
    return driver;
  });
  loading.catch((e: unknown) => {
    if (!stopped) listener.failed(why(e));
  });
  const when = (call: (driver: Driver) => void): void => {
    loading.then(
      (driver) => {
        if (!stopped) call(driver);
      },
      () => {},
    );
  };
  return {
    open: (file, from) => when((d) => d.open(file, from)),
    query: (plan, planId) => when((d) => d.query(plan, planId)),
    page: (ask) => loading.then((d) => d.page(ask)),
    stop() {
      if (stopped) return;
      stopped = true;
      void loading.then(
        (d) => d.stop(),
        () => {},
      );
    },
  };
}

/**
 * The native + worker build's engine: a worker of the page's own that runs
 * the engine remote's `serveEngine`, over `postMessage` (decision 68).
 * @param start Starts the worker.
 */
export function workerEngine(start: () => EnginePort, listener: EngineListener): NativeEngine {
  const client = engineClient(start(), listener);
  return {
    open: (file, from) => client.open(file, from),
    query: (plan, planId) => client.query(plan, planId),
    page: (ask) => client.page(ask),
    stop: () => client.terminate(),
  };
}
