// The engine's parse loop, with no bus (decisions 8 and 68): every build runs
// it. `startEngine` (start.ts) wraps it with decision 10's topics, for the
// Isoloop build; the plain native build calls it on the main thread, and the
// native + worker build runs it in a worker (`serveEngine`, serve.ts). The
// rules each build must pass live here once:
//
// - progress names the open file's `id` and `size` (decisions 85 and 86) and
//   carries `outputLines`, `outputBytes` and the plan's `planId` (decision
//   88), with `aggregate` when that plan has one, so a reader knows which
//   lines a stop leaves partial;
// - each error names the open file's `id` (decision 89), and only the errors
//   of a file's first ERRORS_PER_FILE lines with errors go out (decision 91);
// - the parse runs in slices of at most 10 ms, one engine call at a time, so
//   a page waits at most a slice (decision 26);
// - errors, progress, stats and the checkpoint go out together, at most every
//   `publishEveryMs`, and once more when the parse is done;
// - a parse that stops on an error says why and stays stopped until the next
//   file (decision 78): a plan that comes meanwhile, or while the slice that
//   fails still runs, waits for it;
// - output pages have no lines until a slice has gone through for the file
//   under its plan, so a stop before that never leaves a count of 0 to show;
// - an aggregate's lines are partial until it has read the whole file, so when
//   the parse stops first, output pages have no lines and say
//   `incomplete_aggregate`;
// - the crash control, where nothing supervises the engine, is such an error
//   (decision 93), and `block` busy-loops the thread the engine runs on
//   (decision 12).
import { BLOCK_MS, busy, ERRORS_PER_FILE } from 'editor-contracts/values';
import type { LineError, Progress } from 'editor-contracts';
import type {
  Checkpoint,
  Engine,
  Page,
  PageRequest,
  ParseError,
  ParseStats,
  ParseStep,
  ProgressBlocked,
} from '../contract/engine.ts';
import type { QueryPlan } from '../contract/plan.ts';
import { isOpenElsewhere, OutputLostError } from '../ts/output.ts';

/** How often progress, stats and the checkpoint go out during a parse. */
export const PUBLISH_EVERY_MS = 100;

/** A file to open: a `file.opened` record's value. */
export type Opened = { id: string; name: string; size: number } & (
  | { file: Blob }
  | { path: string }
);

/** Progress before any file, and the start of each one. */
export const EMPTY_PROGRESS: Progress = {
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
 * The step's errors that are among the file's first ERRORS_PER_FILE lines
 * with errors, the only ones published (decision 91). The step's stats count
 * the file's errors so far, from its start: a restarted engine resumes them
 * from the checkpoint, so the limit holds across a restart. The step's own
 * errors are the last of that count, in line order.
 */
export function firstErrors(step: Pick<ParseStep, 'errors' | 'stats'>): ParseError[] {
  const before = step.stats.errors - step.errors.length;
  return step.errors.slice(0, Math.max(0, ERRORS_PER_FILE - before));
}

/** The code a parse that stopped on `e` publishes (decision 78). */
const blockedBy = (e: unknown): ProgressBlocked => {
  if (isOpenElsewhere(e)) return 'open_elsewhere';
  if (e instanceof DOMException && e.name === 'QuotaExceededError') return 'no_space';
  return 'failed';
};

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

/** The output page of an aggregate the parse stopped in the middle of. */
const incompletePage = (request: PageRequest): Page => ({
  ...emptyPage(request),
  unavailable: 'incomplete_aggregate',
});

/** What goes out after a slice, all at once. */
export interface DriverState {
  /** The slice's errors among the file's first ERRORS_PER_FILE, each with the file's id. */
  errors: LineError[];
  /** With the file's id and size, the output's line count and the plan's id. */
  progress: Progress;
  stats: ParseStats;
  checkpoint: Checkpoint;
  /** The parse reached the file's end. */
  done: boolean;
}

export interface DriverOptions {
  /** The engine to drive. The driver owns it from now on, and closes it on `stop`. */
  engine: Engine;
  /**
   * Hears each slice's state, at most every `publishEveryMs` and at the end.
   * What it hands on, it hands on at once, with no await between, so a crash
   * between two tasks never leaves an error out ahead of the checkpoint past
   * it. The next state waits for its promise.
   */
  onState: (state: DriverState) => void | Promise<void>;
  /**
   * The parse stopped on an error (decision 78), or its output was lost after
   * it: the progress it had, with `blocked`. It stays stopped until the next
   * `open`.
   */
  onBlocked: (progress: Progress) => void;
  /** The bytes of a file to open. Default: its `file`, or its `path` in OPFS. */
  readFile?: (opened: Opened) => Promise<Blob>;
  /** How often state goes out during a parse. Default {@link PUBLISH_EVERY_MS}. */
  publishEveryMs?: number;
}

/** The parse loop around an engine, with no bus. */
export interface Driver {
  /**
   * Opens `file`, from `from` when given, in place of the one open: a new
   * file, or the same one again from a newer checkpoint.
   */
  open(file: Opened, from?: Checkpoint): void;
  /**
   * Sets the plan the output is made by, with its `planId` (decision 88),
   * and parses again to rebuild the output. While the parse is stopped, it's
   * held for the next open.
   */
  query(plan: QueryPlan, planId: string): void;
  /**
   * A page of the open file or its output; an empty one before a file is
   * open. An output page is also empty until the plan's first slice, and
   * once the parse has stopped before an aggregate read the whole file: that
   * one carries `unavailable: 'incomplete_aggregate'`.
   */
  page(request: PageRequest): Promise<Page>;
  /** The parse of the open file stopped on an error, and waits for the next open. */
  readonly halted: boolean;
  /** The newest checkpoint of the open file: the one it was opened from, then the engine's own. */
  readonly at: Checkpoint | undefined;
  /** Keeps the thread the engine runs on busy for `BLOCK_MS`, at once (decision 12). */
  block(): void;
  /**
   * Throws in the engine, as a crash where nothing supervises it (decision
   * 93): in the queue, so it comes before any call made after it, a slice or
   * not, and the parse stops with `failed` (decision 78) until the next open.
   */
  crash(): void;
  /** Ends the parse and closes the engine; settles once it's closed. */
  stop(): Promise<void>;
}

/** What the crash control throws in the engine. */
export const CRASH_MESSAGE = 'the crash control threw in the engine';

/** What a progress record says of the plan its output is made under: its id, and whether it has an aggregate. */
type PlanStamp = Pick<Progress, 'planId' | 'aggregate'>;

/** A step with what the driver adds to its progress: the output's line count and the plan's stamp. */
type Stamped = ParseStep & { outputLines: number; plan: PlanStamp };

/** A step's progress, before the file's id and size. */
const progressOf = ({ progress, outputLines, plan }: Stamped): Progress => ({
  ...progress,
  outputLines,
  ...plan,
});

/** Starts driving `options.engine`. Nothing parses until a file is opened. */
export function driveEngine(options: DriverOptions): Driver {
  const { engine, onState, onBlocked } = options;
  const readFile = options.readFile ?? readOpenedFile;
  const publishEveryMs = options.publishEveryMs ?? PUBLISH_EVERY_MS;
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
   * A slice of the open file has gone through under the plan the engine
   * runs, so its output is one that was made. Before that a count with no
   * `groupBy` already has its one line, of 0, and a parse that stops there,
   * as on a lost writer, would leave it for the page (isoloop/web#503). Only
   * set in the queue, with the call it's about.
   */
  let made = false;
  /**
   * The last slice under the plan the engine runs said `done`, so its output
   * is made from the whole file. Set and cleared with {@link made}.
   */
  let whole = false;
  /** The plan the engine runs has an aggregate, whose lines are partial until it's {@link whole}. */
  let aggregates = false;
  /**
   * The parse stopped partway through an aggregate: its counts cover only
   * part of the file, and no slice will finish them, so they're no output to
   * show (isoloop/web#508). A plain plan's lines are each right as they are.
   */
  const incomplete = (): boolean => halted && made && aggregates && !whole;
  /** Runs `plan` in the engine: its output starts again. Throws for a plan the engine refuses. */
  const apply = (plan: QueryPlan, id: string): void => {
    engine.query(plan);
    made = false;
    whole = false;
    aggregates = plan.aggregate !== undefined;
    // The plan's id is taken only once the engine runs it (decision 88).
    planId = id;
  };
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
  /** The newest checkpoint of the open file: the engine's own, or the one it opened from. */
  let at: Checkpoint | undefined;
  /**
   * The progress last sent for the open file. Every record carries the
   * file's `id` (decision 85), so the viewer can tell a resumed parse from
   * another file.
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
   * The id of the plan the engine runs (decision 88): set in the same engine
   * call as the plan, so a step is stamped with the plan it was made under,
   * never one that arrived since.
   */
  let planId: string | undefined;
  /** The stamp of the plan the engine runs; empty before one is applied. */
  const planStamp = (): PlanStamp =>
    planId === undefined ? {} : { planId, ...(aggregates ? { aggregate: true } : {}) };
  const withId = (progress: Progress): Progress =>
    openId === undefined
      ? progress
      : { ...progress, id: openId, ...(openSize === undefined ? {} : { size: openSize }) };

  /** Errors found since the last state went out: they go out with the checkpoint past them. */
  let held: ParseError[] = [];
  let lastFlush = -Infinity;

  /**
   * Sends the held errors, then progress, stats and the checkpoint, in one
   * state. At most ERRORS_PER_FILE errors are ever held ({@link firstErrors}).
   * Once the driver stops, or another file opens, what's held goes unsent.
   */
  const flush = async (step: Stamped): Promise<void> => {
    lastFlush = performance.now();
    const errors = held;
    held = [];
    // Each error names its file, as progress does, so a reader keeps the open file's.
    const id = openId;
    shown = withId(progressOf(step));
    await onState({
      errors: id === undefined ? errors : errors.map(({ line, reason }) => ({ line, reason, id })),
      progress: shown,
      stats: step.stats,
      checkpoint: step.checkpoint,
      done: step.done,
    });
  };

  /**
   * The parse of open number `mine` stopped on `e`. The progress it had goes
   * out again with `blocked`, and the driver waits for the next file, so no
   * stop is silent (decision 78): `open_elsewhere` when another tab holds a
   * file, where the page offers what to do (decision 30); `no_space` when
   * storage is full; `failed` for any other error. Pages stay answered
   * after `no_space` and `failed`, from what the engine has (input pages
   * only while the file can be read, output pages only while its writer
   * lives, and none of an aggregate that hadn't read the whole file); after
   * another tab's hold they're empty.
   */
  const stoppedBy = (e: unknown, mine: number): void => {
    // A stop or a newer open since makes the error moot.
    if (stopped || mine !== generation) return;
    console.error(`The engine stopped on ${opened?.name ?? 'a file'}:`, e);
    const blocked = blockedBy(e);
    if (blocked === 'open_elsewhere') ready = false;
    halted = true;
    onBlocked({ ...shown, blocked });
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
    // `halted` is set by an error that ends this loop, or by a crash between
    // two slices, and `parseAgain` starts none while it's set.
    // The crash control sets `halted` from the queue, between two slices.
    const canParse = (): boolean => current() && ready && !halted;
    /** The last slice whose state hasn't gone out: it goes out before a stop's code. */
    let unsent: Stamped | undefined;
    try {
      // One slice, its state and a turn for the page before the next: each
      // waits on the last, so the awaits are in the loop.
      /* oxlint-disable eslint/no-await-in-loop */
      while (canParse()) {
        // This slice sees every plan applied so far.
        again = false;
        const step = await run(
          haltingOn(mine, async (): Promise<Stamped> => {
            const parsed = await engine.parse();
            // The output's line count, read in the same call as the step, so
            // the pair matches: a page past the end carries the total alone.
            const { total } = await engine.page({ of: 'output', from: PAST_END, count: 1 });
            made = true;
            whole = parsed.done;
            return { ...parsed, outputLines: total, plan: planStamp() };
          }),
        );
        // A crash queued behind this slice may have run already: its code is
        // out, and no state may follow it.
        if (!current() || halted) return;
        at = step.checkpoint;
        held.push(...firstErrors(step));
        unsent = step;
        if (step.done || performance.now() - lastFlush >= publishEveryMs) {
          unsent = undefined;
          await flush(step);
        }
        if (step.done) return;
        // Lets the page in: a request, a new plan or a new file.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      /* oxlint-enable eslint/no-await-in-loop */
    } catch (e) {
      // The state of the last slice that went through goes out first, so the
      // stop's code carries the progress the engine had, not the last sent.
      if (unsent && current())
        await flush(unsent).catch((error: unknown) => {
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

  return {
    get halted() {
      return halted;
    },
    get at() {
      return at;
    },

    query(plan, id) {
      // Decided in the queue, when the plan's turn comes, so a plan that
      // arrives while the slice that fails is still running is held too.
      void run(() => {
        if (halted) {
          heldPlan = { plan, id };
          return;
        }
        heldPlan = undefined;
        apply(plan, id);
      })
        // A held plan asks too: `parseAgain` refuses while stopped.
        .then(parseAgain)
        .catch((e: unknown) => console.error('The engine refused a plan:', e));
    },

    open(file, from) {
      if (stopped) return;
      opened = file;
      generation += 1;
      const mine = generation;
      ready = false;
      halted = false;
      parsing = false;
      again = false;
      held = [];
      openId = file.id;
      openSize = undefined;
      shown = withId(
        from ? { ...EMPTY_PROGRESS, bytes: from.offset, lines: from.line } : EMPTY_PROGRESS,
      );
      at = from;
      void run(async () => {
        if (mine !== generation) return;
        // Of the file before, whatever comes of this open.
        made = false;
        whole = false;
        // The plan held while the last parse was stopped, so the file opens
        // under it. Taken here, in the queue, so a plan queued before this
        // open still replaces it.
        const plan = heldPlan;
        heldPlan = undefined;
        if (plan)
          try {
            apply(plan.plan, plan.id);
          } catch (e) {
            console.error('The engine refused a plan:', e);
          }
        // The plan the file opens under, so a stop before the first slice
        // names it. Read here, in the queue: a restarted engine gets its plan
        // and its file together, and the plan is applied only now.
        shown = { ...shown, ...planStamp() };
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
    },

    block() {
      busy(BLOCK_MS);
    },

    crash() {
      if (stopped) return;
      const mine = generation;
      void run(() => {
        if (mine === generation) halted = true;
        throw new Error(CRASH_MESSAGE);
      }).catch((e: unknown) => stoppedBy(e, mine));
    },

    page(request) {
      const ofOutput = request.of === 'output';
      const noLines = (): Page =>
        ofOutput && incomplete() ? incompletePage(request) : emptyPage(request);
      if (!ready) return Promise.resolve(noLines());
      const mine = generation;
      return run(async () => {
        // The engine isn't asked: until the plan's first slice it has no output to give.
        if (ofOutput && !made) return emptyPage(request);
        try {
          const page = await engine.page(request);
          // An aggregate already dropped over the memory cap still says that.
          return ofOutput && incomplete() && page.unavailable === undefined ? noLines() : page;
        } catch (e) {
          // The output is gone for good, as when the writer worker died after
          // the parse: no slice is left to meet it, so the page says it
          // (isoloop/web#450). A running parse meets it in its next slice. Any
          // other failed page, such as another tab's hold while it reads the
          // file, may come when it's asked again.
          if (e instanceof OutputLostError && !halted && !parsing) stoppedBy(e, mine);
          return noLines();
        }
      });
    },

    stop() {
      stopped = true;
      generation += 1;
      return run(() => engine.close()).then(
        () => {},
        () => {},
      );
    },
  };
}
