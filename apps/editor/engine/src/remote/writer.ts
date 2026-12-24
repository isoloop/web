// The writer worker (decision 80, amended 2026-12-11). The main thread has no
// sync access handle, so an engine there sends its output to a small worker,
// which keeps it in the same store as the engine's isolate: a file in OPFS's
// `editor/output/`, through a sync access handle opened only while it reads or
// writes (decision 30). Output pages are read back through it too. Where the
// worker has no OPFS, output stays in memory on the main thread, under
// decision 28's cap, as in the other builds.
//
// `serveWriter` is the worker's side and `writerClient` the engine's. Both
// come from `./Engine`, and the shell's worker file loads `./Engine` through
// Module Federation's runtime, so the code stays in the engine remote.
import {
  createMemoryOutput,
  createOpfsOutput,
  OutputLostError,
  type OutputDirectory,
  type OutputStore,
} from '../ts/output.ts';
import type { Lines } from '../ts/pages.ts';
import { OUTPUT_DIR, outputFileName, syncDirectory, syncDirectoryAt } from './opfs.ts';

/** A call to the worker, numbered so its answer finds it. */
export type WriterCall = { n: number } & (
  | { call: 'open'; id: string }
  | { call: 'append'; store: number; lines: readonly string[] }
  | { call: 'page'; store: number; from: number; count: number }
  | { call: 'clear'; store: number }
  | { call: 'close'; store: number }
  | { call: 'remove'; id: string }
);

/**
 * An error as it crosses to the main thread: a `DOMException` keeps its name,
 * so the engine maps it as it does in an isolate (`blockedBy` in start.ts):
 * another tab's hold (decision 30) and a full quota (`no_space`, decision 78).
 */
export type SentError = { name: string; message: string; dom: boolean };

/**
 * The worker's answer to call `n`, a failure that ends every call, or, once
 * as it starts, the name of the lock it holds for as long as it lives.
 */
export type WriterAnswer =
  | { alive: string }
  | { n: number; value: unknown }
  | { n: number; error: SentError }
  | { failed: SentError };

export const sendError = (e: unknown): SentError =>
  e instanceof Error || e instanceof DOMException
    ? { name: e.name, message: e.message, dom: e instanceof DOMException }
    : { name: 'Error', message: String(e), dom: false };

const rebuild = ({ name, message, dom }: SentError): Error => {
  if (dom) return new DOMException(message, name);
  const error = new Error(message);
  error.name = name;
  return error;
};

export interface ServeOptions {
  /** Where the output files go. Default: OPFS's `editor/output/`, or undefined without sync access handles. */
  directory?: () => Promise<OutputDirectory | undefined>;
  /**
   * Takes the lock `name` for as long as the worker lives, and calls `held`
   * once it has it. Default: {@link holdLock}.
   */
  hold?: (name: string, held: () => void) => void;
}

/**
 * Takes the Web Lock `name` and never lets it go: the browser does, when the
 * worker ends, however it ends. Without Web Locks it does nothing, and only
 * the worker's `error` event says it's gone.
 */
function holdLock(name: string, held: () => void): void {
  webLocks()
    ?.request(name, () => {
      held();
      return new Promise<never>(() => {});
    })
    .catch((e: unknown) => console.warn('The output writer took no lock:', e));
}

/** `navigator.locks`, which an insecure page doesn't have. */
const webLocks = (): LockManager | undefined =>
  'locks' in navigator ? navigator.locks : undefined;

/**
 * The worker's side: answers {@link WriterCall}s through `post`. Calls run one
 * at a time, in the order they came: two at once on one file would each open
 * a sync access handle, and the second would fail as if another tab held it.
 * @param post Sends an answer to the main thread.
 * @returns Takes each call the main thread sends.
 */
export function serveWriter(
  post: (answer: WriterAnswer) => void,
  options: ServeOptions = {},
): (call: WriterCall) => void {
  const dir = (options.directory ?? (async () => opfsDirectory()))();
  const stores = new Map<number, OutputStore>();
  let next = 0;
  let queue: Promise<unknown> = Promise.resolve();
  // A name no other worker has, in this tab or another.
  const alive = `editor-writer:${Date.now()}-${Math.random()}`;
  (options.hold ?? holdLock)(alive, () => post({ alive }));

  const store = (n: number): OutputStore => {
    const found = stores.get(n);
    if (!found) throw new Error(`no output store ${n}`);
    return found;
  };

  const answer = async (call: WriterCall): Promise<unknown> => {
    switch (call.call) {
      case 'open': {
        const found = await dir;
        // No OPFS here: the main thread keeps the output in memory.
        if (!found) return { store: undefined };
        const n = (next += 1);
        stores.set(n, await createOpfsOutput(found, outputFileName(call.id)));
        return { store: n };
      }
      case 'append': {
        const s = store(call.store);
        await s.append(call.lines);
        return s.total;
      }
      case 'page':
        return store(call.store).page(call.from, call.count);
      case 'clear':
        await store(call.store).clear();
        return 0;
      case 'close': {
        const s = stores.get(call.store);
        stores.delete(call.store);
        await s?.close();
        return undefined;
      }
      case 'remove': {
        const found = await dir;
        // In the background, so the next open doesn't wait for it.
        if (found) void removeOutput(found, outputFileName(call.id));
        return undefined;
      }
      default:
        throw new Error('the writer was sent a call it does not know');
    }
  };

  return (call) => {
    queue = queue
      .then(() => answer(call))
      .then(
        (value) => post({ n: call.n, value }),
        (e: unknown) => post({ n: call.n, error: sendError(e) }),
      );
  };
}

/** How long a removal waits between tries while a handle still holds the file. */
const HELD_RETRY_MS = 250;
/** How many tries a removal makes, so about 2 s in all. */
const HELD_TRIES = 8;

const isHeld = (e: unknown): boolean =>
  e instanceof DOMException &&
  (e.name === 'NoModificationAllowedError' || e.name === 'InvalidStateError');

/**
 * Removes an output file a failed writer left. A worker that died lets go of
 * its handle when the browser tears it down, which can lag, so it tries again
 * for a while; a file another tab still holds stays, as when another file
 * opens (the shell removes it later), and so does one already gone.
 */
async function removeOutput(dir: OutputDirectory, name: string): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one try at a time
      await dir.removeEntry(name);
      return;
    } catch (e) {
      if (!isHeld(e)) return;
      if (tries >= HELD_TRIES) {
        console.warn(`The output file ${name} was not removed:`, e);
        return;
      }
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- waits between tries
    await new Promise((resolve) => {
      setTimeout(resolve, HELD_RETRY_MS);
    });
  }
}

async function opfsDirectory(): Promise<OutputDirectory | undefined> {
  const found = await syncDirectoryAt(OUTPUT_DIR);
  return found && syncDirectory(found);
}

/** The worker as the main thread sees it: a `Worker`, or a test's fake. */
export interface WriterPort {
  postMessage(call: WriterCall): void;
  addEventListener(type: 'message', fn: (e: { data: WriterAnswer }) => void): void;
  addEventListener(type: 'error', fn: (e: { message?: string }) => void): void;
  terminate(): void;
}

export interface WriterClient {
  /** Opens a file's output in the worker, or in memory where the worker has no OPFS. */
  openOutput(id: string): Promise<OutputStore>;
  /** The worker failed: every call fails from now on, and a new client is needed. */
  readonly failed: boolean;
  /**
   * The ids whose output file this worker may have made and hasn't closed:
   * after a failure, what the next worker removes.
   */
  readonly unclosed: readonly string[];
  /** Removes the output file of `id`, unless another tab holds it. */
  removeOutput(id: string): Promise<void>;
  /** Ends the worker once the calls sent so far are answered. */
  terminate(): void;
}

/**
 * The engine's side: output stores whose calls go to the writer worker, an
 * extra hop for each write and each output page (decision 80). The worker's
 * errors come back as they were thrown there, so the engine reports a lock
 * or a full quota as in its isolate.
 *
 * A worker that dies fails every call from then on with
 * {@link OutputLostError}. Its `error` event tells of a script error, but a
 * worker can also end without one, and then its calls would never settle and
 * the engine would wait for good (isoloop/web#450). So the worker holds a
 * lock while it lives, and this side waits for the same lock: getting it
 * means the worker is gone.
 */
export function writerClient(port: WriterPort): WriterClient {
  let next = 0;
  let failed: Error | undefined;
  const waiting = new Map<number, { resolve(value: unknown): void; reject(e: Error): void }>();
  let ending = false;
  /** Ids opened in the worker and not closed there. */
  const open = new Set<string>();

  /** Ends the wait for the worker's lock. */
  const ended = new AbortController();
  const endPort = (): void => {
    ended.abort();
    port.terminate();
  };

  const failAll = (why: string): void => {
    // The first reason stays: a worker's error may be followed by its end.
    if (failed) return;
    const error = new OutputLostError(why);
    failed = error;
    for (const w of waiting.values()) w.reject(error);
    waiting.clear();
    // Ending was waiting for these calls: none is left.
    if (ending) endPort();
  };

  /** Fails every call once the worker's lock is free: the worker is gone. */
  const watch = (lock: string): void => {
    webLocks()
      ?.request(lock, { signal: ended.signal }, () => failAll('the output writer ended'))
      .catch((e: unknown) => {
        if (!ended.signal.aborted) console.warn('The output writer’s lock was not watched:', e);
      });
  };

  port.addEventListener('message', ({ data }) => {
    if ('failed' in data) {
      failAll(data.failed.message);
      return;
    }
    if ('alive' in data) {
      watch(data.alive);
      return;
    }
    const w = waiting.get(data.n);
    if (!w) return;
    waiting.delete(data.n);
    if ('error' in data) w.reject(rebuild(data.error));
    else w.resolve(data.value);
    if (ending && waiting.size === 0) endPort();
  });
  port.addEventListener('error', (e) => {
    failAll(`the output writer stopped: ${e.message ?? 'its script failed'}`);
  });

  type Body = WriterCall extends infer C ? (C extends WriterCall ? Omit<C, 'n'> : never) : never;
  const call = <T>(body: Body): Promise<T> => {
    if (failed) return Promise.reject(failed);
    if (ending) return Promise.reject(new Error('the output writer has ended'));
    next += 1;
    const n = next;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each call's answer is the type its caller names
    const answer = new Promise<unknown>((resolve, reject) => {
      waiting.set(n, { resolve, reject });
    }) as Promise<T>;
    port.postMessage({ ...body, n });
    return answer;
  };

  return {
    get failed() {
      return failed !== undefined;
    },
    get unclosed() {
      return [...open];
    },
    removeOutput: (id) => call<undefined>({ call: 'remove', id }),
    async openOutput(id) {
      // Counted from the call on: the worker may make the file and then fail.
      open.add(id);
      let store: number | undefined;
      try {
        ({ store } = await call<{ store: number | undefined }>({ call: 'open', id }));
      } catch (e) {
        // The worker answered with an error, so it's done with the file. One
        // that failed may have made it first: the next worker removes it.
        if (e !== failed) open.delete(id);
        throw e;
      }
      if (store === undefined) {
        open.delete(id);
        return createMemoryOutput();
      }
      let total = 0;
      return {
        get total() {
          return total;
        },
        // A file in OPFS is never full: past the quota a write throws instead.
        full: false,
        async append(lines) {
          if (lines.length === 0) return;
          total = await call<number>({ call: 'append', store, lines });
        },
        page: (from, count) => call<Lines>({ call: 'page', store, from, count }),
        async clear() {
          total = await call<number>({ call: 'clear', store });
        },
        async close() {
          total = 0;
          // A failed worker can't close it, and the next file must still
          // open: the next worker removes the file (`unclosed`).
          if (failed) return;
          await call<undefined>({ call: 'close', store }).then(
            () => open.delete(id),
            (e: unknown) => {
              if (!failed) throw e;
            },
          );
        },
      };
    },
    terminate() {
      if (ending) return;
      ending = true;
      if (waiting.size === 0) endPort();
    },
  };
}

/** Output stores through a writer worker, for an engine on the main thread (decision 80). */
export interface WriterOutput {
  /** Opens a file's output, in a new worker when the last one failed. */
  openOutput(id: string): Promise<OutputStore>;
  /** Ends the worker once the calls sent so far are answered. */
  end(): void;
}

/**
 * Starts a writer worker now, so it loads while the page does, and opens
 * output through it. One that failed, such as one whose engine remote didn't
 * load, is replaced on the next open, so opening a file again starts over.
 * The output files a failed worker may have left are removed by the next
 * worker that works: an id stays to be removed until a worker takes the
 * removal, across as many failed workers as come between.
 * @param start Starts a writer worker.
 */
export function writerOutput(start: () => WriterPort): WriterOutput {
  let writer = writerClient(start());
  /** Output files failed workers left, that no worker has taken to remove yet. */
  const left = new Set<string>();
  return {
    openOutput(id) {
      if (writer.failed) {
        for (const old of writer.unclosed) left.add(old);
        writer.terminate();
        writer = writerClient(start());
        // In the background: the open below doesn't wait for it (decision 77).
        for (const old of left)
          writer.removeOutput(old).then(
            () => left.delete(old),
            (e: unknown) => {
              console.warn(`The output of ${old} was not removed:`, e);
            },
          );
      }
      return writer.openOutput(id);
    },
    end: () => writer.terminate(),
  };
}
