// The engine remote's one piece of code, run on the main thread by `./Engine`
// and in an isolate by `./Engine.isolate` (decision 7): the topics of
// decision 10 wired to an `Engine`.
//
// - `file.opened`, `query` and `parse.checkpoint` are read from `earliest`,
//   so a restarted engine gets the file, the plan and where it got to back
//   from the bus and resumes there (decision 27). The checkpoint and the plan
//   are subscribed to first: in an isolate one port delivers in order, so
//   they arrive before the file. Before it opens a file, the engine reads
//   the checkpoint on the bus with a `watch` (under the subscribe grant), so
//   its first publish is never below it. A checkpoint that comes later
//   anyway, ahead of the parse, opens the file again from it, unless the
//   parse stopped on an error (decision 78).
// - A parse that stops on an error says why on `parse.progress` and stays
//   stopped until the next file: a plan that comes meanwhile, or while the
//   slice that fails still runs, waits for it.
// - The parse runs in slices of at most 10 ms, one engine call at a time,
//   so a `results.page` request waits at most a slice (decision 26).
// - Errors, progress, stats and the checkpoint go out together, at most
//   every PUBLISH_EVERY_MS (sooner past ERRORS_PER_FLUSH errors), and once
//   more when the parse is done.
// - `file.keep` copies the open file into OPFS in pieces, between which the
//   bus answers pages (decision 84).
import {
  CURRENT,
  fileKeep,
  fileOpened,
  keptFileName,
  partFileName,
  STORED_DIR,
  parseCheckpoint,
  parseErrors,
  parseProgress,
  parseStats,
  query,
  resultsPage,
  type KeepReply,
  type Progress,
} from 'editor-contracts';
import type { EditorBus } from 'editor-contracts/bus';
import type {
  Checkpoint,
  Engine,
  Page,
  PageRequest,
  ParseError,
  ParseStep,
  ProgressBlocked,
} from '../contract/engine.ts';
import type { QueryPlan } from '../contract/plan.ts';
import {
  createMemoryOutput,
  createOpfsOutput,
  type OutputDirectory,
  type SyncHandle,
  writeAll,
} from '../ts/output.ts';
import { createTsEngine, PIECE_BYTES } from '../ts/ts-engine.ts';

/** How often progress, stats and the checkpoint go out during a parse. */
export const PUBLISH_EVERY_MS = 100;
/**
 * How long the engine waits, once a file has arrived, for the first view of
 * its watch on `parse.checkpoint` before it opens the file without it. A
 * watch can be refused or fail to start, and `watch` has no error callback
 * to say so.
 */
export const WATCH_WAIT_MS = 1_000;
/** Most errors in one flush, so the bus never has 1,000 calls waiting (it refuses more). */
const ERRORS_PER_FLUSH = 500;
/** Where the output files go in OPFS, apart from the bus's `isoloop/` (decision 29). */
const OUTPUT_DIR = ['editor', 'output'] as const;

/** A `file.opened` record's value. */
export type Opened = { id: string; name: string; size: number } & (
  | { file: Blob }
  | { path: string }
);

export interface StartOptions {
  /** The engine to run. Default: the TypeScript engine, writing its output to OPFS where a worker can. */
  createEngine?: () => Engine;
  /** The bytes of a `file.opened` record. Default: its `file`, or its `path` in OPFS. */
  readFile?: (opened: Opened) => Promise<Blob>;
  /** How often progress, stats and the checkpoint go out during a parse. Default {@link PUBLISH_EVERY_MS}. */
  publishEveryMs?: number;
  /** How long to wait, once a file has arrived, for the checkpoint on the bus before opening without it. Default {@link WATCH_WAIT_MS}. */
  watchWaitMs?: number;
  /** Where `file.keep` copies files, or undefined where there is no sync access handle. Default: OPFS's `editor/files/` from a worker. */
  keepDirectory?: () => Promise<KeepDirectory | undefined>;
  /** The storage left, as `navigator.storage.estimate()` gives it. Default: that. */
  estimate?: () => Promise<{ quota?: number; usage?: number }>;
}

const EMPTY_PROGRESS: Progress = {
  bytes: 0,
  lines: 0,
  outputBytes: 0,
  outputLines: 0,
  ms: 0,
  reparsedBytes: 0,
};

/** A page asked for past any output's end: it carries the output's total and no lines. */
const PAST_END = Number.MAX_SAFE_INTEGER;

/**
 * Whether opening a file failed because another tab holds it (decision 30):
 * `NoModificationAllowedError` on Chromium and Firefox, `InvalidStateError`
 * on WebKit.
 */
const isOpenElsewhere = (e: unknown): boolean =>
  e instanceof DOMException &&
  (e.name === 'NoModificationAllowedError' || e.name === 'InvalidStateError');

/** The code a parse that stopped on `e` publishes (decision 78). */
const blockedBy = (e: unknown): ProgressBlocked => {
  if (isOpenElsewhere(e)) return 'open_elsewhere';
  if (e instanceof DOMException && e.name === 'QuotaExceededError') return 'no_space';
  return 'failed';
};

/** The OPFS directory at `path`, or undefined where a sync access handle can't be had. */
async function syncDirectoryAt(
  path: readonly string[],
): Promise<FileSystemDirectoryHandle | undefined> {
  const syncHandles =
    typeof FileSystemFileHandle !== 'undefined' &&
    'createSyncAccessHandle' in FileSystemFileHandle.prototype;
  if (!syncHandles || typeof navigator === 'undefined' || !navigator.storage?.getDirectory)
    return undefined;
  try {
    let dir = await navigator.storage.getDirectory();
    for (const name of path)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one level at a time
      dir = await dir.getDirectoryHandle(name, { create: true });
    return dir;
  } catch {
    // No OPFS, as in WebKit's temporary sessions (decision 28): output stays in memory.
    return undefined;
  }
}

/** How long `file.keep` waits between tries for a file another handle still holds. */
const HELD_RETRY_MS = 250;
/** How many tries `file.keep` makes, so about 5 s in all. */
const HELD_TRIES = 20;

/**
 * A sync access handle on `file`, trying again for a few seconds while
 * another one holds it: an engine killed mid-copy lets go of its handle when
 * the browser tears its worker down, which can lag the restart.
 */
async function openHeld(file: {
  createSyncAccessHandle(): Promise<SyncHandle>;
}): Promise<SyncHandle> {
  for (let tries = 1; ; tries++) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one try at a time
      return await file.createSyncAccessHandle();
    } catch (e) {
      if (!isOpenElsewhere(e) || tries >= HELD_TRIES) throw e;
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- waits between tries
    await new Promise((resolve) => {
      setTimeout(resolve, HELD_RETRY_MS);
    });
  }
}

/** Where `file.keep` copies files: an output directory that can also rename a file. */
export type KeepDirectory = OutputDirectory & {
  /** Renames `from` to `to` in this directory. */
  rename(from: string, to: string): Promise<void>;
};

/** Where `file.keep` copies files: `editor/files/`, through sync access handles, in a worker only. */
async function keptDirectory(): Promise<KeepDirectory | undefined> {
  const dir = await syncDirectoryAt(STORED_DIR);
  if (!dir) return undefined;
  return {
    ...syncDirectory(dir),
    async rename(from, to) {
      const file = await dir.getFileHandle(from);
      // `move(directory, name)`: the form all three engines take. Not in the DOM's types.
      const move: unknown = Reflect.get(file, 'move');
      if (typeof move !== 'function') throw new Error('this browser cannot rename a stored file');
      await Reflect.apply(move, file, [dir, to]);
    },
  };
}

async function storageEstimate(): Promise<{ quota?: number; usage?: number }> {
  return navigator.storage?.estimate ? navigator.storage.estimate() : {};
}

const isSyncHandle = (value: unknown): value is SyncHandle =>
  typeof value === 'object' &&
  value !== null &&
  ['read', 'write', 'truncate', 'flush', 'close'].every(
    (call) => typeof Reflect.get(value, call) === 'function',
  );

/** An OPFS directory as the output store uses it: `createSyncAccessHandle` is in workers only, and not in the DOM's types. */
function syncDirectory(dir: FileSystemDirectoryHandle): OutputDirectory {
  return {
    async getFileHandle(name, options) {
      const file = await dir.getFileHandle(name, options);
      return {
        async createSyncAccessHandle() {
          const create: unknown = Reflect.get(file, 'createSyncAccessHandle');
          if (typeof create !== 'function') throw new Error('no sync access handles here');
          const handle: unknown = await Reflect.apply(create, file, []);
          if (!isSyncHandle(handle)) throw new Error('not a sync access handle');
          return handle;
        },
      };
    },
    removeEntry: (name) => dir.removeEntry(name),
  };
}

/** The TypeScript engine, with output in OPFS from a worker and in memory elsewhere. */
export function createDefaultEngine(): Engine {
  const dir = syncDirectoryAt(OUTPUT_DIR);
  return createTsEngine({
    openOutput: async (id) => {
      const found = await dir;
      if (!found) return createMemoryOutput();
      return createOpfsOutput(syncDirectory(found), `${encodeURIComponent(id)}.ndjson`);
    },
  });
}

/** A `file.opened` record's bytes: the dropped `File` itself, or the OPFS file at `path`. */
export async function readOpenedFile(opened: Opened): Promise<Blob> {
  if ('file' in opened) return opened.file;
  const parts = opened.path.split('/').filter(Boolean);
  const name = parts.pop();
  if (!name) throw new Error(`no file at "${opened.path}"`);
  let dir = await navigator.storage.getDirectory();
  for (const part of parts)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one level at a time
    dir = await dir.getDirectoryHandle(part);
  return (await dir.getFileHandle(name)).getFile();
}

const emptyPage = ({ of, from }: PageRequest): Page => ({ of, from, lines: [], cut: [], total: 0 });

/** A step with what the wiring adds to its progress: the output's line count and the plan's id. */
type Stamped = ParseStep & { outputLines: number; planId: string | undefined };

/** A step's progress as `parse.progress` carries it, before the file's id and size. */
const progressOf = ({ progress, outputLines, planId }: Stamped): Progress => ({
  ...progress,
  outputLines,
  ...(planId === undefined ? {} : { planId }),
});

/**
 * Starts the engine on a bus.
 * @param bus The shell's kernel on the main thread, or `ctx.bus` in an isolate.
 * @param options The engine and how files are read; the defaults are the app's.
 * @returns Stops it.
 */
export function startEngine(bus: EditorBus, options: StartOptions = {}): () => void {
  const engine = (options.createEngine ?? createDefaultEngine)();
  const readFile = options.readFile ?? readOpenedFile;
  const publishEveryMs = options.publishEveryMs ?? PUBLISH_EVERY_MS;
  const watchWaitMs = options.watchWaitMs ?? WATCH_WAIT_MS;
  const keepDirectory = options.keepDirectory ?? keptDirectory;
  const estimate = options.estimate ?? storageEstimate;
  let stopped = false;

  // One engine call at a time, as the contract asks: parse slices, pages
  // and plan changes queue here.
  let queue: Promise<unknown> = Promise.resolve();
  const run = <T>(call: () => T | Promise<T>): Promise<T> => {
    const result = queue.then(call);
    queue = result.catch(() => {});
    return result;
  };

  let opened: Opened | undefined;
  /** The engine has the file open and can page it. */
  let ready = false;
  /**
   * The parse of the open file stopped on an error (decision 78): no slice
   * runs until the next open, a new plan included, so the refused call isn't
   * retried and the code stays on the page. A failing slice sets it inside
   * its queued call, so every call queued behind that one sees it.
   */
  let halted = false;
  /**
   * The newest plan that came while the parse was stopped. It isn't applied
   * then, since applying it empties the output and no parse would rebuild
   * it, so pages would show an empty or wrong result. The next open applies
   * it; a plan applied before that replaces it.
   * Its `planId` goes with it, taken only when it is applied.
   */
  let heldPlan: { plan: QueryPlan; id: string } | undefined;
  /** Bumped on each open: a parse loop of an older one stops. */
  let generation = 0;
  let parsing = false;
  /**
   * A new plan asked for a parse while a loop ran: the loop may have just
   * taken its last slice under the old plan, so it runs again when it ends.
   */
  let again = false;
  /** The newest checkpoint of the open file: the engine's own, or one read from the bus. */
  let at: Checkpoint | undefined;
  /**
   * The progress last published for the open file. Every record after the
   * first carries the file's `id` (decision 85), so the viewer can tell a
   * resumed parse from another file; the start-up record has none.
   */
  let shown: Progress = EMPTY_PROGRESS;
  /** The id of the file open now, which each progress record carries. */
  let openId: string | undefined;
  /**
   * The size of the file open now, in bytes, once it's read: the blob's own,
   * not `file.opened`'s, which a publisher writes (decision 86). Records
   * carry it next to `id`, so the viewer sizes its scroll range by bytes.
   */
  let openSize: number | undefined;
  /**
   * The id of the plan the engine runs, from `query` (decision 88): set in
   * the same engine call as the plan, so a step is stamped with the plan it
   * was made under, never one that arrived since.
   */
  let planId: string | undefined;
  const withId = (progress: Progress): Progress =>
    openId === undefined
      ? progress
      : { ...progress, id: openId, ...(openSize === undefined ? {} : { size: openSize }) };
  /** The newest checkpoint read from the bus for each file id. */
  const saved = new Map<string, Checkpoint>();
  /**
   * The watch on `parse.checkpoint` has given its first view. Until then the
   * engine may parse (after the wait) but publishes no checkpoint short of
   * the file's end: one could be below the checkpoint on the bus it hasn't
   * seen. A restart meanwhile resumes from the older checkpoint.
   */
  let viewed = false;

  /** Errors found since the last flush: they go out with the checkpoint past them. */
  let held: ParseError[] = [];
  let lastFlush = -Infinity;

  /**
   * Sends the held errors, then progress, stats and the checkpoint. The last
   * errors and the state are handed to the bus in one go, with no await
   * between, and a crash ends a worker between two tasks, so a restarted
   * engine doesn't resume from a checkpoint older than an error on the bus.
   * Past ERRORS_PER_FLUSH errors, the earlier ones go out first, a batch at
   * a time, so the bus never has 1,000 calls waiting; a crash between two
   * batches reports those errors again after the restart. Once the engine
   * stops, or another file opens, the rest goes unsent.
   */
  const flush = async (step: Stamped, current: () => boolean): Promise<void> => {
    lastFlush = performance.now();
    const errors = held;
    held = [];
    // Each error names its file, as progress does, so a reader from `earliest` keeps the open file's.
    const id = openId;
    const publish = (some: ParseError[]): Promise<void>[] =>
      some.map((error) => bus.publish(parseErrors, id === undefined ? error : { ...error, id }));
    let from = 0;
    for (; errors.length - from > ERRORS_PER_FLUSH; from += ERRORS_PER_FLUSH) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- a batch at a time
      await Promise.all(publish(errors.slice(from, from + ERRORS_PER_FLUSH)));
      if (!current()) return;
    }
    await Promise.all([
      ...publish(errors.slice(from)),
      bus.publish(parseProgress, (shown = withId(progressOf(step)))),
      bus.publish(parseStats, step.stats),
      ...(viewed || step.done
        ? [bus.publish(parseCheckpoint, step.checkpoint, { key: CURRENT })]
        : []),
    ]);
  };

  /**
   * The parse of open number `mine` stopped on `e`. The progress it had goes
   * out again with `blocked`, and the engine waits for the next file, so no
   * stop is silent (decision 78): `open_elsewhere` when another tab holds a
   * file, where the page offers what to do (decision 30); `no_space` when
   * storage is full; `failed` for any other error. Pages stay answered
   * after `no_space` and `failed`, from what the engine has (input pages
   * only while the file can be read); after another tab's hold they're
   * empty.
   */
  const stoppedBy = (e: unknown, mine: number): void => {
    // A stop or a newer open since makes the error moot.
    if (stopped || mine !== generation) return;
    console.error(`The engine stopped on ${opened?.name ?? 'a file'}:`, e);
    const blocked = blockedBy(e);
    if (blocked === 'open_elsewhere') ready = false;
    halted = true;
    void bus.publish(parseProgress, { ...shown, blocked });
  };

  /**
   * `call`, a slice of parse number `mine`, setting `halted` before its
   * error goes on: a plan queued behind the slice that fails is then held,
   * whatever the loop awaits before {@link stoppedBy}.
   */
  const haltingOn =
    <T>(mine: number, call: () => Promise<T>) =>
    async (): Promise<T> => {
      try {
        return await call();
      } catch (e) {
        if (!stopped && mine === generation) halted = true;
        throw e;
      }
    };

  const loop = async (mine: number): Promise<void> => {
    parsing = true;
    const current = (): boolean => !stopped && mine === generation;
    // `halted` is set only by an error that ends this loop, and `parseAgain`
    // starts none while it's set.
    const canParse = (): boolean => current() && ready;
    /** The last slice whose state hasn't gone out: it goes out before a stop's code. */
    let unsent: Stamped | undefined;
    try {
      // One slice, its publishes and a turn for the bus before the next:
      // each waits on the last, so the awaits are in the loop.
      /* oxlint-disable eslint/no-await-in-loop */
      while (canParse()) {
        // This slice sees every plan applied so far.
        again = false;
        const step = await run(
          haltingOn(mine, async (): Promise<Stamped> => {
            const made = await engine.parse();
            // The output's line count, read in the same call as the step, so
            // the pair matches: a page past the end carries the total alone.
            const { total } = await engine.page({ of: 'output', from: PAST_END, count: 1 });
            return { ...made, outputLines: total, planId };
          }),
        );
        if (!current()) return;
        at = step.checkpoint;
        held.push(...step.errors);
        unsent = step;
        if (
          step.done ||
          held.length >= ERRORS_PER_FLUSH ||
          performance.now() - lastFlush >= publishEveryMs
        ) {
          unsent = undefined;
          await flush(step, current);
        }
        if (step.done) return;
        // Lets the bus deliver: a request, a new plan or a new file.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      /* oxlint-enable eslint/no-await-in-loop */
    } catch (e) {
      // The state of the last slice that went through goes out first, so the
      // stop's code carries the progress the engine had, not the last sent.
      if (unsent && current())
        await flush(unsent, current).catch((error: unknown) => {
          console.error('The engine could not publish its state before stopping:', error);
        });
      stoppedBy(e, mine);
    } finally {
      if (mine === generation) {
        parsing = false;
        if (again) parseAgain();
      }
    }
  };

  function parseAgain(): void {
    if (parsing) {
      again = true;
      return;
    }
    again = false;
    if (ready && !halted && !stopped) void loop(generation);
  }

  /**
   * Sets `plan` on the engine, then parses again to rebuild the output. While
   * the parse is stopped, it's held for the next open instead. That's decided
   * in the queue, when the plan's turn comes, so a plan that arrives while
   * the slice that fails is still running is held too.
   */
  const applyPlan = (plan: QueryPlan, id: string): void => {
    void run(() => {
      if (halted) {
        heldPlan = { plan, id };
        return;
      }
      heldPlan = undefined;
      engine.query(plan);
      // The plan's id is taken only once the engine runs it (decision 88).
      planId = id;
    })
      // A held plan asks too: `parseAgain` refuses while stopped.
      .then(parseAgain)
      .catch((e: unknown) => console.error('The engine refused a plan:', e));
  };

  /** Opens the current file, from its saved checkpoint when there is one. */
  const open = (): void => {
    const file = opened;
    if (!file || stopped) return;
    generation += 1;
    const mine = generation;
    ready = false;
    halted = false;
    parsing = false;
    again = false;
    held = [];
    const from = saved.get(file.id);
    openId = file.id;
    openSize = undefined;
    shown = withId({
      ...(from ? { ...EMPTY_PROGRESS, bytes: from.offset, lines: from.line } : EMPTY_PROGRESS),
      // The plan applied so far, so a blocked record names the plan the output is under.
      ...(planId === undefined ? {} : { planId }),
    });
    at = from;
    void run(async () => {
      if (mine !== generation) return;
      // The plan held while the last parse was stopped, so the file opens
      // under it. Taken here, in the queue, so a plan queued before this
      // open still replaces it.
      const plan = heldPlan;
      heldPlan = undefined;
      if (plan)
        try {
          engine.query(plan.plan);
          // Its id only now that it's applied, on the records from here on.
          planId = plan.id;
          shown = { ...shown, planId };
        } catch (e) {
          console.error('The engine refused a plan:', e);
        }
      const blob = await readFile(file);
      // Another open or a stop may have come while the file was read.
      if (mine !== generation || stopped) return;
      openSize = blob.size;
      shown = withId(shown);
      await engine.open({ id: file.id, name: file.name, blob }, from);
    })
      .then(() => {
        if (mine !== generation || stopped) return;
        ready = true;
        parseAgain();
      })
      .catch((e: unknown) => stoppedBy(e, mine));
  };

  /** Keeps the newest checkpoint seen for its file. */
  const keep = (checkpoint: Checkpoint): void => {
    const known = saved.get(checkpoint.id);
    if (!known || checkpoint.offset > known.offset) saved.set(checkpoint.id, checkpoint);
  };

  /**
   * The checkpoint on the bus is known: the watch's first view came, or it
   * didn't within `watchWaitMs` of a file arriving. No file opens before, so
   * the first publish is never below the checkpoint on the bus.
   */
  let primed = false;
  /** The wait for the first view, from the first file on. */
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const prime = (): void => {
    if (primed || stopped) return;
    primed = true;
    clearTimeout(waiting);
    open();
  };

  /**
   * A checkpoint read from the bus: kept, and resumed from when it is ahead
   * of the parse, unless the parse stopped on an error: that waits for the
   * next file (decision 78).
   */
  const read = (checkpoint: Checkpoint): void => {
    keep(checkpoint);
    if (primed && !halted && opened?.id === checkpoint.id && checkpoint.offset > (at?.offset ?? 0))
      open();
  };

  /** The keep asked for the open file: running, or done with its path. One file's only. */
  let keeping: { id: string; reply: Promise<KeepReply> } | undefined;

  /**
   * Copies `file` into `editor/files/` in pieces of PIECE_BYTES, through a
   * sync access handle opened for the copy only, letting the bus answer
   * pages between pieces. It writes under the part name (`partFileName` of
   * the file's own name, as long as the kept name) and renames the file once
   * whole, so a copy cut short by a crash or a tab closing never shows as
   * kept; the shell removes the part later. Whatever fails removes what was
   * copied: past the quota it answers `no_space`, and otherwise throws.
   */
  const copy = async (file: Opened & { file: Blob }): Promise<KeepReply> => {
    const dir = await keepDirectory();
    if (!dir) return { refused: 'no_opfs' };
    const { quota, usage } = await estimate();
    if (quota !== undefined && usage !== undefined && quota - usage < file.file.size)
      return { refused: 'no_space' };
    const name = keptFileName(file.id, file.name);
    const part = partFileName(file.id, file.name);
    let handle: SyncHandle | undefined;
    try {
      handle = await openHeld(await dir.getFileHandle(part, { create: true }));
      handle.truncate(0);
      // One piece, then a turn for the bus: the awaits are the point.
      /* oxlint-disable eslint/no-await-in-loop */
      for (let offset = 0; offset < file.file.size; offset += PIECE_BYTES) {
        const piece = new Uint8Array(
          await file.file.slice(offset, offset + PIECE_BYTES).arrayBuffer(),
        );
        writeAll(handle, piece, offset);
        if (stopped) throw new Error('the engine stopped while it kept a file');
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      /* oxlint-enable eslint/no-await-in-loop */
      handle.flush();
      handle.close();
      handle = undefined;
      await dir.rename(part, name);
      return { path: [...STORED_DIR, name].join('/') };
    } catch (e) {
      try {
        handle?.close();
      } catch {
        // Closed already.
      }
      await dir.removeEntry(part).catch(() => {});
      if (e instanceof DOMException && e.name === 'QuotaExceededError')
        return { refused: 'no_space' };
      throw e;
    }
  };

  /**
   * {@link copy}, answering any error but the quota with `failed` (decision
   * 84, as amended): a name the browser refuses, a handle that stays held, a
   * stop mid-copy. A thrown handler sends no reply, and the shell would wait
   * out its whole timeout.
   */
  const copyOrFail = (file: Opened & { file: Blob }): Promise<KeepReply> =>
    copy(file).catch((e: unknown): KeepReply => {
      console.error(`The engine couldn't keep ${file.name}:`, e);
      return { refused: 'failed' };
    });

  /** Whether the kept file a reply names is still there: "clear stored files" in a tab may have removed it. */
  const stillKept = async (reply: KeepReply): Promise<boolean> => {
    if (!('path' in reply)) return true;
    const dir = await keepDirectory();
    const name = reply.path.split('/').pop();
    if (!dir || name === undefined) return false;
    return dir.getFileHandle(name, { create: false }).then(
      () => true,
      () => false,
    );
  };

  /**
   * Answers `file.keep` (decision 84). An id that isn't the open file is
   * `not_open`, kept before or not. For the open file, the same id gets the
   * same answer and one copy: a request during the copy waits for it, one
   * after gets its path, once the file is checked to be still there; when it
   * isn't, it's copied again. A refusal isn't kept, so asking again after
   * clearing space tries again. A file opened by path is already stored.
   */
  const keepFile = async (id: string): Promise<KeepReply> => {
    const file = opened;
    if (!file || file.id !== id) return { refused: 'not_open' };
    if ('path' in file) return { path: file.path };
    const last = keeping;
    if (last?.id === id) {
      const reply = await last.reply;
      if (await stillKept(reply).catch(() => false)) return reply;
      if (keeping === last) keeping = undefined;
      // Another request may have started the copy again meanwhile.
      if (keeping?.id === id) return keeping.reply;
    }
    const mine = { id, reply: copyOrFail(file) };
    keeping = mine;
    const forget = (): void => {
      if (keeping === mine) keeping = undefined;
    };
    void mine.reply.then((reply) => {
      if ('refused' in reply) forget();
    });
    return mine.reply;
  };

  const offs = [
    bus.watch(
      parseCheckpoint,
      (view) => {
        viewed = true;
        const checkpoint = view.get(CURRENT);
        if (checkpoint) read(checkpoint);
        prime();
      },
      { keys: [CURRENT] },
    ),
    bus.subscribe(
      parseCheckpoint,
      // One from before a restart, ahead of where the parse is: resume from it.
      (record) => read(record.value),
      { from: 'earliest' },
    ),
    bus.subscribe(
      query,
      (record) => {
        const { planId: id, ...plan }: QueryPlan & { planId: string } = record.value;
        applyPlan(plan, id);
      },
      { from: 'earliest' },
    ),
    bus.subscribe(
      fileOpened,
      (record) => {
        opened = record.value;
        if (primed) {
          open();
          return;
        }
        waiting ??= setTimeout(() => {
          if (primed || stopped) return;
          console.warn(
            `The engine got no view of parse.checkpoint ${watchWaitMs} ms after a file; it opens the file without it.`,
          );
          prime();
        }, watchWaitMs);
      },
      { from: 'earliest' },
    ),
    bus.respond(fileKeep, ({ id }) => keepFile(id)),
    bus.respond(resultsPage, (request) =>
      ready ? run(() => engine.page(request)).catch(() => emptyPage(request)) : emptyPage(request),
    ),
  ];

  // Keyless: the topic keeps its last record only. Says the engine is up
  // before any file; a restarted engine's first step then gives its
  // checkpoint's progress again.
  void bus.publish(parseProgress, EMPTY_PROGRESS);

  return () => {
    stopped = true;
    clearTimeout(waiting);
    generation += 1;
    for (const off of offs) off();
    void run(() => engine.close());
  };
}
