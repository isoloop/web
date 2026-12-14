// "Parse time" on the page's clock (decisions 94 and 97): from the first
// progress record the page hears for a file to the one that says the parse
// reached the file's end. It runs while the parse does, stops at a record
// that says the parse is blocked, and starts again from 0 for another file.

/** What the clock needs of a progress record. */
export type ClockProgress = {
  id?: string | undefined;
  size?: number | undefined;
  bytes: number;
  blocked?: string | undefined;
};

export type ParseClock = {
  /** The file the clock is for. */
  readonly file: string;
  /** When the page heard the file's first progress record, ms. */
  readonly start: number;
  /** When the page heard its last one, ms. */
  readonly last: number;
  /** A record said the parse reached the file's end: the clock stopped for good. */
  readonly ended: boolean;
  /** The last record said the parse is blocked: the clock waits for the next. */
  readonly blocked: boolean;
};

/** The parse reached the file's end, unblocked (as `parseDone` in editor/src/panels/errors.ts says it). */
const done = (p: ClockProgress): boolean =>
  p.size !== undefined && p.bytes >= p.size && p.blocked === undefined;

/** The clock after the page hears `progress` at `now`. */
export function nextClock(
  clock: ParseClock | undefined,
  progress: ClockProgress | undefined,
  now: number,
): ParseClock | undefined {
  if (progress?.id === undefined) return clock;
  const ended = done(progress);
  const blocked = progress.blocked !== undefined;
  if (clock?.file !== progress.id)
    return { file: progress.id, start: now, last: now, ended, blocked };
  // An ended parse keeps its time: later records for the file (a query's output) don't move it.
  if (clock.ended) return clock;
  return { ...clock, last: now, ended, blocked };
}

/** The parse's time at `now`, ms, or `undefined` before a file's first record. */
export const clockMs = (clock: ParseClock | undefined, now: number): number | undefined =>
  clock && (clock.ended || clock.blocked ? clock.last : now) - clock.start;
