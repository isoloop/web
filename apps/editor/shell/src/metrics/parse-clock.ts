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
  /** The engine stopped for good after the last record: the clock holds for this file. */
  readonly halted: boolean;
};

/**
 * The parse reached the file's end, unblocked. Unlike `parseDone` in
 * editor/src/panels/errors.ts, not with `engine_down`: `haltClock` holds the clock there.
 */
const done = (p: ClockProgress): boolean =>
  p.size !== undefined && p.bytes >= p.size && p.blocked === undefined;

/**
 * The clock after the page hears `progress` at `now`. A clock the engine's
 * stop held stays held for its file (the engine stays down until a reload);
 * another file's record starts a new one, which runs.
 */
export function nextClock(
  clock: ParseClock | undefined,
  progress: ClockProgress | undefined,
  now: number,
): ParseClock | undefined {
  if (progress?.id === undefined) return clock;
  // The page's own record repeats the last one it heard, so the clock holds there (`haltClock`).
  if (progress.blocked === 'engine_down' && clock?.file === progress.id) return haltClock(clock);
  const ended = done(progress);
  const blocked = progress.blocked !== undefined;
  if (clock?.file !== progress.id)
    return { file: progress.id, start: now, last: now, ended, blocked, halted: false };
  // An ended parse keeps its time, and a held one its figure: later records for the file don't move them.
  if (clock.ended || clock.halted) return clock;
  return { ...clock, last: now, ended, blocked };
}

/**
 * The clock once the page says the engine stopped for good, as it does after
 * the fourth crash in a row: it holds at the last record it heard, as at a
 * record that says the parse failed. Only another file's record starts a
 * clock again.
 */
export const haltClock = (clock: ParseClock | undefined): ParseClock | undefined =>
  clock && !clock.ended && !clock.halted ? { ...clock, halted: true } : clock;

/** The clock as the strip keeps it, with what it last heard. */
export type ClockState = {
  readonly clock: ParseClock | undefined;
  /** The last progress record the clock heard. */
  readonly seen: unknown;
  /** Whether the engine had stopped for good at the last step. */
  readonly stopped: boolean;
};

export const NO_CLOCK: ClockState = { clock: undefined, seen: undefined, stopped: false };

/**
 * The clock after a render that has `progress` as the newest record and
 * `stopped` as the engine's state, at `now`. It runs during the render, so
 * "Parse time" fills in the same render as "Parsed". The same record moves it
 * once however often the strip renders, and the engine's stop holds the
 * clock running then only once, so another file opened after starts a clock
 * that runs.
 */
export function clockStep(
  state: ClockState,
  progress: ClockProgress | undefined,
  stopped: boolean,
  now: number,
): ClockState {
  let { clock } = state;
  if (progress !== state.seen) clock = nextClock(clock, progress, now);
  if (stopped && !state.stopped) clock = haltClock(clock);
  if (clock === state.clock && progress === state.seen && stopped === state.stopped) return state;
  return { clock, seen: progress, stopped };
}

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

/** What the strip shows from the parse, each `undefined` for "—". */
export type FileFigures = {
  parseMs: number | undefined;
  bytes: number | undefined;
  size: number | undefined;
  reparsed: number | undefined;
};

/**
 * The parse's figures for the file open now. Progress and a clock for
 * another file give "—": after the engine stopped for good, a file opened
 * since gets no progress record, and the last file's figures aren't its.
 * Before the page has said which file is open, the progress's file counts.
 */
export function fileFigures({
  progress,
  clock,
  openId,
  openSize,
  now,
}: {
  progress: (ClockProgress & { reparsedBytes: number }) | undefined;
  clock: ParseClock | undefined;
  openId: string | undefined;
  openSize: number | undefined;
  now: number;
}): FileFigures {
  const file = openId ?? progress?.id;
  const p = file !== undefined && progress?.id === file ? progress : undefined;
  const c = file !== undefined && clock?.file === file ? clock : undefined;
  return {
    parseMs: clockMs(c, Math.max(now, c?.last ?? now)),
    bytes: p?.bytes,
    size: p ? (p.size ?? openSize) : undefined,
    reparsed: p?.reparsedBytes,
  };
}
