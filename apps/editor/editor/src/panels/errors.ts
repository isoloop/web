// What the error list keeps of `parse.errors` (decision 81): one entry per
// line, the first SHOWN_ERRORS lines of the open file. The engine publishes
// only those (ERRORS_PER_FILE, decision 91), so the topic, which keeps the last
// 1,000, still holds the open file's when an editor restarts, and a reader
// that falls behind loses none of them. How many lines aren't records is the
// summary's count (`parse.stats`), which the engine keeps exact.
//
// Each error names its file (`id`, added by the engine's bus wiring), and the
// list reads the topic from `earliest`, so an editor that restarts fills it
// again from what the topic holds, and keeps only the open file's. The open
// file is the one the newest progress record names; errors of a file before
// it are dropped, and any that come late are ignored. The topic is at least
// once, so the list keeps one entry per line.
//
// Once the parse has reached the file's end, a list with fewer than the
// first SHOWN_ERRORS lines the summary counts is missing some, and says so.
// It says so only after that has held for MISSED_AFTER_MS: progress, stats
// and errors come on their own subscriptions, so the last errors can come
// just after the progress record that says the parse is done.
//
// An error with no `id`, from before the wiring added it, counts for the
// file the next progress record names: the engine sends a step's errors just
// before its progress.
import { ERRORS_PER_FILE, type LineError } from 'editor-contracts';

/** Errors the list keeps and shows: the first lines of the file, all the engine publishes. */
export const SHOWN_ERRORS = ERRORS_PER_FILE;

/** How long the list must stay short of the file's first errors, once the parse is done, before it says so. */
export const MISSED_AFTER_MS = 2_000;

/** One file's errors. */
export interface FileErrors {
  /** The first lines with an error, in line order, one entry per line. */
  shown: readonly LineError[];
}

export interface ErrorList {
  /** The open file, from the newest progress record. */
  id?: string;
  /** Errors by file: the open file's, and any of a file no progress record has named yet. */
  files: ReadonlyMap<string, FileErrors>;
  /** Files opened before the open one: their errors are ignored. */
  retired: ReadonlySet<string>;
  /** Errors with no `id` since the last progress record. */
  since: FileErrors;
}

const NONE: FileErrors = { shown: [] };

export const NO_ERRORS: ErrorList = { files: new Map(), retired: new Set(), since: NONE };

function addTo(had: FileErrors, error: LineError): FileErrors {
  const last = had.shown.at(-1);
  const keep =
    !had.shown.some((e) => e.line === error.line) &&
    (had.shown.length < SHOWN_ERRORS || (last !== undefined && error.line < last.line));
  if (!keep) return had;
  const { id: _id, ...entry } = error;
  return {
    shown: [...had.shown, entry].toSorted((a, b) => a.line - b.line).slice(0, SHOWN_ERRORS),
  };
}

/** `b`'s errors added to `a`'s. */
function merge(a: FileErrors, b: FileErrors): FileErrors {
  return b.shown.reduce(addTo, a);
}

/** An error record came. */
export function addError(list: ErrorList, error: LineError): ErrorList {
  if (error.id === undefined) {
    const since = addTo(list.since, error);
    return since === list.since ? list : { ...list, since };
  }
  if (list.retired.has(error.id)) return list;
  const had = list.files.get(error.id) ?? NONE;
  const next = addTo(had, error);
  if (next === had) return list;
  return { ...list, files: new Map(list.files).set(error.id, next) };
}

/**
 * A progress record came, naming the open file: the errors with no id since
 * the last one are its, and a new file drops the errors of every other.
 * A record with no id changes nothing.
 */
export function addProgress(list: ErrorList, id: string | undefined): ErrorList {
  if (id === undefined) return list;
  const mine = merge(list.files.get(id) ?? NONE, list.since);
  if (id === list.id) {
    if (mine === list.files.get(id) && list.since === NONE) return list;
    return { ...list, files: new Map(list.files).set(id, mine), since: NONE };
  }
  // The files before are done with: their late errors are ignored.
  const retired = new Set(list.retired);
  for (const other of list.files.keys()) if (other !== id) retired.add(other);
  if (list.id !== undefined) retired.add(list.id);
  return { id, files: new Map([[id, mine]]), retired, since: NONE };
}

/** The open file's errors, with those that have no id yet. */
const current = (list: ErrorList): FileErrors =>
  merge(list.id === undefined ? NONE : (list.files.get(list.id) ?? NONE), list.since);

/** The entries to show: one per line, in line order. */
export const shownErrors = (list: ErrorList): readonly LineError[] => current(list).shown;

/**
 * Whether the list is short of the file's first lines with errors: the parse
 * has reached the file's end (`done`), and the list holds fewer than the
 * first SHOWN_ERRORS of the `total` the summary counts.
 */
export const missingFirst = (shown: number, total: number | undefined, done: boolean): boolean =>
  done && total !== undefined && shown < Math.min(total, SHOWN_ERRORS);

/**
 * Whether the list says "No errors": it's empty, the summary counts none
 * (or has no count yet), and it doesn't say it's missing some. A list still
 * short of the errors the summary counts stays empty until the note.
 */
export const saysNone = (shown: number, total: number | undefined, missed: boolean): boolean =>
  shown === 0 && !total && !missed;

/**
 * Whether the parse has reached the file's end: the progress record's bytes
 * reach its size, and the parse didn't stop on an error (`blocked`), which
 * keeps the progress it had. An engine that went down for good after that
 * (`engine_down`) doesn't undo it.
 */
export const parseDone = (
  progress: { size?: number; bytes: number; blocked?: string } | undefined,
): boolean =>
  progress?.size !== undefined &&
  progress.bytes >= progress.size &&
  (progress.blocked === undefined || progress.blocked === 'engine_down');

/**
 * Says the list is missing errors only once it has been short of them for
 * `ms` with no new error and no other file: errors that come just after the
 * progress record that says the parse is done never show the note. Progress
 * and stats for the same file, such as a new query's after the parse, don't
 * start the wait again, nor hide a note shown.
 * @param ms How long the list must stay short.
 * @param show Gets whether to show the note.
 * @returns `update`, called with `missingFirst`'s answer, the open file's id
 * and its shown errors each time the progress, stats or errors change, and
 * `stop`.
 */
export function missedNote(
  ms: number,
  show: (missed: boolean) => void,
): {
  update: (short: boolean, id: string | undefined, shown: readonly LineError[]) => void;
  stop: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: { short: boolean; id: string | undefined; shown: readonly LineError[] } | undefined;
  const stop = (): void => clearTimeout(timer);
  return {
    update: (short, id, shown) => {
      // Nothing that counts as a change: the wait goes on, or the note stays.
      if (last && last.short === short && last.id === id && last.shown === shown) return;
      last = { short, id, shown };
      stop();
      show(false);
      if (short) timer = setTimeout(() => show(true), ms);
    },
    stop,
  };
}
