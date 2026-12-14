// "Parse time" on the page's clock (decisions 94 and 97): from the first
// progress record the page hears for a file to the one that says the parse
// reached the file's end. It runs while the parse does, holds its figure at
// a record that says the parse is blocked, counts that time once the parse
// runs on, and starts again from 0 for another file. It also holds once the
// page says the engine stopped for good (`haltClock`), at the last record it
// heard.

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
  /** The engine stopped for good after the last record: the clock holds until a record comes. */
  readonly halted: boolean;
};

/** The parse reached the file's end, unblocked (as `parseDone` in editor/src/panels/errors.ts says it). */
const done = (p: ClockProgress): boolean =>
  p.size !== undefined && p.bytes >= p.size && p.blocked === undefined;

/**
 * The clock after the page hears `progress` at `now`. With the engine
 * `stopped` for good, a record for the same file keeps the clock held; only
 * another file's starts it.
 */
export function nextClock(
  clock: ParseClock | undefined,
  progress: ClockProgress | undefined,
  now: number,
  stopped = false,
): ParseClock | undefined {
  if (progress?.id === undefined) return clock;
  const ended = done(progress);
  const blocked = progress.blocked !== undefined;
  if (clock?.file !== progress.id)
    return { file: progress.id, start: now, last: now, ended, blocked, halted: false };
  // An ended parse keeps its time: later records for the file (a query's output) don't move it.
  if (clock.ended) return clock;
  if (stopped) return haltClock(clock);
  return { ...clock, last: now, ended, blocked, halted: false };
}

/**
 * The clock once the page says the engine stopped for good, as it does after
 * the fourth crash in a row: it holds at the last record it heard, as at a
 * record that says the parse failed. Only another file's record moves it
 * again.
 */
export const haltClock = (clock: ParseClock | undefined): ParseClock | undefined =>
  clock && !clock.ended && !clock.halted ? { ...clock, halted: true } : clock;

/** The parse's time at `now`, ms, or `undefined` before a file's first record. */
export const clockMs = (clock: ParseClock | undefined, now: number): number | undefined =>
  clock && (clock.ended || clock.blocked || clock.halted ? clock.last : now) - clock.start;

/**
 * The progress "Parsed" and "Parsed again" read: the newest record that
 * names a file. A restarted engine's first record names none, so the figures
 * keep the last file's until its next one, and show "—" only before a file
 * is open (decision 99).
 */
export const fileProgress = <P extends { id?: string | undefined }>(
  last: P | undefined,
  progress: P | undefined,
): P | undefined => (progress?.id !== undefined ? progress : last);
