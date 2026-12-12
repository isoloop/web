// What the error list keeps of `parse.errors` (decision 81): one entry per
// line, the first SHOWN_ERRORS lines of the file, so a file of a million bad
// lines keeps a hundred. The topic is at least once: an engine that restarts
// reports the errors since its checkpoint again, and a line already kept
// isn't kept twice. How many lines aren't records is the summary's count
// (`parse.stats`), which the engine keeps exact.
//
// An error record doesn't name its file. The engine sends a step's errors
// just before its progress, so the errors that came since the last progress
// record belong to the file the next one names: when that's a new file, the
// list keeps only those.
import type { LineError as ParseError } from 'editor-contracts';

/** Errors the list keeps and shows: the first lines of the file. */
export const SHOWN_ERRORS = 100;

export interface ErrorList {
  /** The file the list is of, from the last progress record. */
  id?: string;
  /** The first lines with an error, in line order, one entry per line: before the last progress record. */
  kept: readonly ParseError[];
  /** The same, for the errors since the last progress record. */
  since: readonly ParseError[];
}

export const NO_ERRORS: ErrorList = { kept: [], since: [] };

/** `a` and `b` merged in line order, one entry per line, the first SHOWN_ERRORS. */
function merge(a: readonly ParseError[], b: readonly ParseError[]): readonly ParseError[] {
  if (b.length === 0) return a;
  const byLine = new Map<number, ParseError>();
  for (const error of [...a, ...b]) if (!byLine.has(error.line)) byLine.set(error.line, error);
  return [...byLine.values()].toSorted((x, y) => x.line - y.line).slice(0, SHOWN_ERRORS);
}

/** An error record came: kept if it's among the first lines and not kept already. */
export function addError(list: ErrorList, error: ParseError): ErrorList {
  const shown = [...list.kept, ...list.since];
  if (shown.some((e) => e.line === error.line)) return list;
  const last = list.since.at(-1);
  if (list.since.length >= SHOWN_ERRORS && last && error.line > last.line) return list;
  return { ...list, since: merge(list.since, [error]) };
}

/** A progress record came: the errors since belong to its file. A record with no id changes nothing. */
export function addProgress(list: ErrorList, id: string | undefined): ErrorList {
  if (id === undefined) return list;
  if (id !== list.id) return { id, kept: list.since, since: [] };
  if (list.since.length === 0) return list;
  return { id, kept: merge(list.kept, list.since), since: [] };
}

/** The entries to show: one per line, in line order. */
export const shownErrors = (list: ErrorList): readonly ParseError[] => merge(list.kept, list.since);
