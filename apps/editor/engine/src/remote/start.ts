// The engine remote's one piece of code, run on the main thread by `./Engine`
// and in an isolate by `./Engine.isolate` (decision 7): the topics of
// decision 10 wired to the parse loop (drive.ts), which the native builds
// run with no bus.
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
// - What the parse loop sends after a slice goes out on the bus together:
//   errors on `parse.errors`, then `parse.progress`, `parse.stats` and
//   `parse.checkpoint`. A stopped parse's code goes on `parse.progress`.
// - The topics are kept in memory, so a bus that restarts has lost them
//   (isoloop/web#517). The engine then publishes again what it last sent on
//   each of its own, a stop's code included, and the shell publishes the file
//   and the plan again (its src/publish-again.ts). A file or a plan the engine
//   has had before changes nothing: a running parse goes on, a stopped one
//   stays stopped, and an older one never replaces a newer one.
// - `results.page` is answered from the loop, at most a slice late
//   (decision 26).
// - `file.keep` copies the open file into OPFS in pieces, between which the
//   bus answers pages (decision 84).
// - `part.block` naming the engine busy-loops it in its handler (decisions 12
//   and 95), read from `latest`, so a restarted engine never blocks on a
//   record from before.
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
  partBlock,
  query,
  resultsPage,
  type KeepReply,
  type LineError,
  type PartHandle,
  type Progress,
  type Stats,
} from 'editor-contracts';
import type { EditorBus } from 'editor-contracts/bus';
import type { Checkpoint, Engine } from '../contract/engine.ts';
import type { QueryPlan } from '../contract/plan.ts';
import {
  openHeld,
  type OutputDirectory,
  type OutputStore,
  type SyncHandle,
  writeAll,
} from '../ts/output.ts';
import { createTsEngine, PIECE_BYTES } from '../ts/ts-engine.ts';
import { driveEngine, EMPTY_PROGRESS, type Opened } from './drive.ts';
import { opfsOrMemoryOutput, syncDirectory, syncDirectoryAt } from './opfs.ts';
import { writerOutput, type WriterPort } from './writer.ts';

export { firstErrors, PUBLISH_EVERY_MS, readOpenedFile, type Opened } from './drive.ts';

/**
 * How long the engine waits, once a file has arrived, for the first view of
 * its watch on `parse.checkpoint` before it opens the file without it. A
 * watch can be refused or fail to start, and `watch` has no error callback
 * to say so.
 */
export const WATCH_WAIT_MS = 1_000;

export interface StartOptions {
  /**
   * The engine to run. Default: the TypeScript engine, writing its output to
   * OPFS: itself in a worker, through `writer` on the main thread, and to
   * memory where neither can.
   */
  createEngine?: () => Engine;
  /**
   * Starts the writer worker the default engine writes its output through,
   * for an engine on the main thread, which has no sync access handle
   * (decision 80). The worker ends when the engine stops. Default: none, so
   * output goes to OPFS where this context can, and to memory elsewhere.
   */
  writer?: () => WriterPort;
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

/**
 * The TypeScript engine, writing its output where `openOutput` says.
 * @param openOutput Default: OPFS from a worker, memory elsewhere
 *   ({@link opfsOrMemoryOutput}). On the main thread the app passes a writer
 *   worker's ({@link writerOutput}, decision 80).
 */
export function createDefaultEngine(
  openOutput: (id: string) => Promise<OutputStore> = opfsOrMemoryOutput(),
): Engine {
  return createTsEngine({ openOutput });
}

/**
 * Starts the engine on a bus: the parse loop ({@link driveEngine}) with
 * decision 10's topics around it.
 * @param bus The shell's kernel on the main thread, or `ctx.bus` in an isolate.
 * @param options The engine and how files are read; the defaults are the app's.
 * @returns Stops it, and blocks or crashes it: an engine on the main thread
 *   has no supervisor, so its crash stops the parse with `failed` (decision 93).
 */
export function startEngine(bus: EditorBus, options: StartOptions = {}): PartHandle {
  const writer = options.writer && writerOutput(options.writer);
  const endWriter = (): void => writer?.end();
  const watchWaitMs = options.watchWaitMs ?? WATCH_WAIT_MS;
  const keepDirectory = options.keepDirectory ?? keptDirectory;
  const estimate = options.estimate ?? storageEstimate;
  let stopped = false;

  /**
   * The watch on `parse.checkpoint` has given its first view. Until then the
   * engine may parse (after the wait) but publishes no checkpoint short of
   * the file's end: one could be below the checkpoint on the bus it hasn't
   * seen. A restart meanwhile resumes from the older checkpoint.
   */
  let viewed = false;

  /**
   * What the engine last published on each of its topics, for a bus that has
   * lost them. Only what went out: no checkpoint that was held back while
   * `viewed` was false. `errors` are the progress's file's, by line, at most
   * ERRORS_PER_FILE of them.
   */
  const sent: {
    progress: Progress;
    stats?: Stats;
    checkpoint?: Checkpoint;
    errors: Map<number, LineError>;
  } = { progress: EMPTY_PROGRESS, errors: new Map() };
  /** Keeps the progress about to go out; another file's drops the errors of the last. */
  const keepProgress = (progress: Progress): void => {
    if (progress.id !== sent.progress.id) sent.errors.clear();
    sent.progress = progress;
  };
  /**
   * Publishes {@link sent} again on a bus that restarted, handed over in one
   * go and in `onState`'s order, for the same reason.
   */
  const publishAgain = (): void => {
    if (stopped) return;
    const { progress, stats, checkpoint, errors } = sent;
    Promise.all([
      ...[...errors.values()].map((error) => bus.publish(parseErrors, error)),
      bus.publish(parseProgress, progress),
      ...(stats ? [bus.publish(parseStats, stats)] : []),
      ...(checkpoint ? [bus.publish(parseCheckpoint, checkpoint, { key: CURRENT })] : []),
    ]).catch((e: unknown) =>
      console.error('The engine could not publish its state again after the bus restarted:', e),
    );
  };

  const driver = driveEngine({
    engine: (
      options.createEngine ?? (() => createDefaultEngine(writer && ((id) => writer.openOutput(id))))
    )(),
    ...(options.readFile && { readFile: options.readFile }),
    ...(options.publishEveryMs !== undefined && { publishEveryMs: options.publishEveryMs }),
    /**
     * The errors, then progress, stats and the checkpoint, handed to the bus
     * in one go, with no await between: a crash ends a worker between two
     * tasks, so a restarted engine doesn't resume from a checkpoint older
     * than an error on the bus. At most ERRORS_PER_FILE errors go out at
     * once, well under the 1,000 calls the bus lets wait.
     */
    onState: async ({ errors, progress, stats, checkpoint, done }) => {
      keepProgress(progress);
      for (const error of errors) sent.errors.set(error.line, error);
      sent.stats = stats;
      if (viewed || done) sent.checkpoint = checkpoint;
      await Promise.all([
        ...errors.map((error) => bus.publish(parseErrors, error)),
        bus.publish(parseProgress, progress),
        bus.publish(parseStats, stats),
        ...(viewed || done ? [bus.publish(parseCheckpoint, checkpoint, { key: CURRENT })] : []),
      ]);
    },
    onBlocked: (progress) => {
      keepProgress(progress);
      void bus.publish(parseProgress, progress);
    },
  });

  /**
   * Every file and plan the engine has taken, by id: each open and each plan
   * has a fresh one. They only grow: one id per open and per published plan,
   * for the engine's life.
   */
  const files = new Set<string>();
  const plans = new Set<string>();
  /** The newest `file.opened` record. */
  let opened: Opened | undefined;
  /** The newest checkpoint read from the bus for each file id. */
  const saved = new Map<string, Checkpoint>();

  /** Opens the current file, from its saved checkpoint when there is one. */
  const open = (): void => {
    if (!opened || stopped) return;
    driver.open(opened, saved.get(opened.id));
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
    if (
      primed &&
      !driver.halted &&
      opened?.id === checkpoint.id &&
      checkpoint.offset > (driver.at?.offset ?? 0)
    )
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
        // Had already: published again after a bus restart.
        if (plans.has(id)) return;
        plans.add(id);
        driver.query(plan, id);
      },
      { from: 'earliest' },
    ),
    bus.subscribe(
      fileOpened,
      (record) => {
        // As with the plans: this one is open or was replaced since.
        if (files.has(record.value.id)) return;
        files.add(record.value.id);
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
      // One of the engine's topics is enough: a bus restart empties them all.
      { from: 'earliest', onReset: publishAgain },
    ),
    bus.respond(fileKeep, ({ id }) => keepFile(id)),
    bus.respond(resultsPage, (request) => driver.page(request)),
    bus.subscribe(
      partBlock,
      (record) => {
        if (record.value.part === 'engine' && !stopped) driver.block();
      },
      { from: 'latest' },
    ),
  ];

  // Keyless: the topic keeps its last record only. Says the engine is up
  // before any file; a restarted engine's first step then gives its
  // checkpoint's progress again.
  void bus.publish(parseProgress, EMPTY_PROGRESS);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearTimeout(waiting);
      for (const off of offs) off();
      void driver.stop().then(endWriter);
    },
    block: () => driver.block(),
    crash: () => driver.crash(),
  };
}
