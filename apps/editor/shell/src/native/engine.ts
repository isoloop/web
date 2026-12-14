// The engine in the two native builds (decisions 8 and 68), as the page calls
// it with no kernel: on the main thread in the plain native build, its output
// through the writer worker (decision 80); in a worker of the page's own in
// the native + worker build. Either way it's the engine remote's parse loop,
// and what it sends goes to the page's store (src/native/store.ts).
//
// Nothing supervises it, so the page does what careful code does (decisions
// 93 and 97): on the main thread a crash stops the parse with `failed` and
// nothing restarts it; in the worker, the crash control, a worker error and
// an engine remote that doesn't load all end the worker, and the page starts
// a new one by the kernel's rule (src/native/restarts.ts), giving it the
// plan, then the file from its checkpoint.
import type { PageReply, Progress } from 'editor-contracts';
import type { Watched } from 'editor-contracts/editor-source';
import {
  engineClient,
  type EngineCheckpoint,
  type EngineClient,
  type EngineFile,
  type EngineListener,
  type EnginePlan,
  type EnginePort,
  type EngineState,
  type PageAsk,
} from 'editor-contracts/engine-port';
import { restartRule, type Restarts } from './restarts.ts';
import { watched } from './store.ts';

/** What the engine's controls show: whether it's up to block or crash, and how often it was restarted. */
export interface EngineStatus {
  up: boolean;
  restarts: number;
}

/** The engine as the native page calls it. */
export interface NativeEngine {
  open(file: EngineFile, from?: EngineCheckpoint): void;
  query(plan: EnginePlan, planId: string): void;
  /** Rejects when the engine didn't start, or while its worker restarts. */
  page(ask: PageAsk): Promise<PageReply>;
  /** Keeps the engine's thread busy for `BLOCK_MS` (decision 12). */
  block(): void;
  /** Crashes the engine as decision 93 says for its build. */
  crash(): void;
  status: Watched<EngineStatus>;
  stop(): void;
}

/** The parse loop on the main thread, as the engine remote's `./Engine` gives it. */
type Driver = Pick<NativeEngine, 'open' | 'query' | 'page' | 'block' | 'crash'> & {
  stop(): Promise<void>;
};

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
  const status = watched<EngineStatus>();
  status.set({ up: false, restarts: 0 });
  /** The driver, once loaded: block and crash call it at once. */
  let loaded: Driver | undefined;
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
    else {
      loaded = driver;
      listener.started();
      status.set({ up: true, restarts: 0 });
    }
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
    block: () => {
      if (!stopped) loaded?.block();
    },
    // Through the driver's queue, at once: the parse stops with `failed`, and nothing restarts it.
    crash: () => {
      if (!stopped) loaded?.crash();
    },
    status,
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

/** What the page says ended the worker when the crash control did. */
export const CRASH_WHY = 'the crash control ended its worker';

export interface WorkerEngineOptions {
  /** The restart rule. Default: the kernel's ({@link restartRule}). */
  restarts?: Restarts;
  /** The clock, in ms. Default `performance.now()`. */
  now?: () => number;
  /** Waits `ms`, then calls `fn`; returns the function that cancels it. Default `setTimeout`. */
  after?: (ms: number, fn: () => void) => () => void;
}

const afterTimeout = (ms: number, fn: () => void): (() => void) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/**
 * The native + worker build's engine: a worker of the page's own that runs
 * the engine remote's `serveEngine`, over `postMessage` (decision 68),
 * started again when it ends (decision 97). A new worker gets the plan and
 * its `planId`, then the file, from the newest checkpoint if it's that
 * file's. Pages waiting when a worker ends reject, as do pages asked while
 * none runs; the viewer asks again. Once the rule says no more restarts,
 * `listener.failed` hears why the last worker ended.
 * @param start Starts a worker.
 */
export function workerEngine(
  start: () => EnginePort,
  listener: EngineListener,
  options: WorkerEngineOptions = {},
): NativeEngine {
  const now = options.now ?? (() => performance.now());
  const after = options.after ?? afterTimeout;
  const rule = options.restarts ?? restartRule(now);
  const status = watched<EngineStatus>();
  let restarts = 0;
  status.set({ up: false, restarts });
  let stopped = false;
  /** The worker running now; undefined while one restarts, or once the engine is down. */
  let client: EngineClient | undefined;
  /** When the running worker said it started. */
  let startedAt: number | undefined;
  /** A worker has started before: each one that starts after it is a restart, as the Isoloop build's page counts them. */
  let everStarted = false;
  let cancel: (() => void) | undefined;
  let file: EngineFile | undefined;
  let plan: { plan: EnginePlan; planId: string } | undefined;
  /** The newest checkpoint any worker sent. */
  let checkpoint: EngineCheckpoint | undefined;

  const show = (): void =>
    status.set({ up: client !== undefined && startedAt !== undefined, restarts });

  /** The worker `mine` ended, for `why`: start another, or stay down. */
  const ended = (mine: EngineClient, cause: string): void => {
    if (stopped || client !== mine) return;
    const ran = startedAt === undefined ? undefined : now() - startedAt;
    client = undefined;
    startedAt = undefined;
    mine.terminate();
    show();
    const wait = rule.crashed(ran);
    if (wait === undefined) {
      listener.failed(cause);
      return;
    }
    cancel = after(wait, () => {
      cancel = undefined;
      if (stopped) return;
      boot();
    });
  };

  function boot(): void {
    const mine: EngineClient = engineClient(start(), {
      started() {
        if (client !== mine) return;
        if (everStarted) restarts += 1;
        everStarted = true;
        startedAt = now();
        listener.started();
        show();
      },
      state(state) {
        if (client !== mine) return;
        checkpoint = state.checkpoint;
        listener.state(state);
      },
      blocked(progress) {
        if (client === mine) listener.blocked(progress);
      },
      failed: (cause) => ended(mine, cause),
    });
    client = mine;
    show();
    // The plan first, so the file opens under it, as the Isoloop engine reads `query` before `file.opened`.
    if (plan) mine.query(plan.plan, plan.planId);
    if (file) mine.open(file, checkpoint?.id === file.id ? checkpoint : undefined);
  }

  boot();
  return {
    open(next, from) {
      file = next;
      client?.open(next, from);
    },
    query(next, planId) {
      plan = { plan: next, planId };
      client?.query(next, planId);
    },
    page: (ask) =>
      client ? client.page(ask) : Promise.reject(new Error('the engine’s worker is restarting')),
    block: () => client?.block(),
    crash() {
      if (client && startedAt !== undefined) ended(client, CRASH_WHY);
    },
    status,
    stop() {
      if (stopped) return;
      stopped = true;
      cancel?.();
      client?.terminate();
      client = undefined;
      show();
    },
  };
}
