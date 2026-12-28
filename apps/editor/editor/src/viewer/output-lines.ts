// What the output viewer knows of the output, and which line a scroll offset
// shows (decision 88).
//
// The output's size isn't known while it's made, so its range is half lines,
// half bytes. Up to HALF_LINES output lines it's the output's own height, 20
// px a line, growing as lines arrive, as a list does: an offset there is a
// line. If the output grows past that, the range is set once to its full
// MAX_SCROLL_PX and never changes after; its second half follows the input
// bytes the rest of the output is made from, as the input's range does
// (lines.ts, decision 86). The anchor, the input byte output line HALF_LINES
// is made from, is set once, between the two records either side of it. The
// marks the records leave past it, `(outputBytes, outputLines)`, turn a
// place in the bytes into a line by linear steps between them. A mark is only
// added past the last one, so offsets in the first half never change meaning,
// one in the second half keeps its line once the output there is made, and an
// engine that restarts and builds its output again leaves the view where it
// was.
//
// The output is the file's (`id`) under one plan (`planId`, absent before the
// query box publishes one). Either changing starts it again, in a new
// scrolling element at the top (decision 87). A record of a plan replaced
// since, which can arrive late, changes nothing.
import type { Progress } from 'editor-contracts';
import { LAST_ROWS, MAX_SCROLL_PX, ROW_PX, VIEW_PX } from './geometry.ts';
import type { Mark } from './lines.ts';

/** Output lines the range holds as their own height: its first half. */
export const HALF_LINES = 200_000;
/** Where the range's second half starts: HALF_LINES rows. */
export const HALF_PX = HALF_LINES * ROW_PX;

/** The plan of records that carry no `planId`: before any is published. */
const NO_PLAN = '';

export interface OutputLines {
  /** The file the output is made from, once a record has named one. */
  id?: string;
  /** The plan it's made under; `''` before one is published. */
  planId?: string;
  /** Plans replaced since: their records are ignored. */
  retired: ReadonlySet<string>;
  /** The list's length: output lines made so far. Never shortened under one file and plan. */
  count: number;
  /** The input file's size in bytes. */
  size?: number;
  /** The newest pair seen, `(outputBytes, outputLines)`. Only goes up. */
  last: { bytes: number; lines: number };
  /**
   * The input bytes the running engine's output is made from: the newest
   * record's, or 0 once a record says an engine started. It goes back when a
   * restarted engine makes the output again.
   */
  made: number;
  /**
   * The second half's marks, from the anchor (`lines` HALF_LINES), once the
   * output has passed HALF_LINES lines; until then the range is the lines'
   * own height.
   */
  marks?: readonly Mark[];
  /**
   * The output is made from the whole file. Stays once set, except for an
   * aggregate that is counted again, as by an engine that restarted: its
   * lines are partial again until that count is whole, over a stop too.
   */
  done: boolean;
  /** The plan has an aggregate, as its records say: its lines are partial until {@link done}. */
  aggregate: boolean;
  /** The newest record says the parse stopped, or the engine is down for good (`blocked`, decision 78). */
  stopped: boolean;
}

export const NO_OUTPUT: OutputLines = {
  retired: new Set(),
  count: 0,
  last: { bytes: 0, lines: 0 },
  made: 0,
  done: false,
  aggregate: false,
  stopped: false,
};

/**
 * The lines in the viewer are partial counts nothing will finish: the parse
 * stopped, and the aggregate they're from hadn't read the whole file
 * (isoloop/web#508). None are shown then. Worked out from the records, so it
 * holds whatever the engine can still say of them: a stop before the next
 * plan's first slice names the plan before, and a restarted engine that stops
 * before its first slice has made no output. An output with no lines yet has
 * no partial count to hide.
 */
export const isPartial = (output: OutputLines): boolean =>
  output.stopped && output.aggregate && !output.done && output.count > 0;

/**
 * A whole aggregate whose final lines never came, and won't: the viewer drops
 * the lines it has when the output is whole and asks for the final ones, and
 * the engine crashed before it sent them (isoloop/web#520). None are shown
 * then, as for a partial count ({@link isPartial}). After an ordinary stop
 * only an engine with no output says so (`empty`), since the lines may still
 * be on their way; one that is down for good sends nothing more. An output
 * with no lines has none to miss. Once any final line has come, the count
 * stays.
 */
export const isLost = (
  output: OutputLines,
  pages: { readonly loaded: boolean; readonly empty: boolean },
  down: boolean,
): boolean =>
  output.aggregate &&
  output.done &&
  output.count > 0 &&
  !pages.loaded &&
  (down || (output.stopped && pages.empty));

/** The anchor's byte and the span of input bytes the second half covers. */
function span(output: OutputLines): { from: number; bytes: number } {
  const from = output.marks?.[0]?.bytes ?? 0;
  return { from, bytes: Math.max(1, (output.size ?? 0) - from) };
}

/**
 * A mark at `bytes` and `lines`, its top line `lines` less the share of a
 * screen the place is down the second half, so the anchor shows its own line
 * at the top and the file's end shows the last screen. Never above the mark
 * before.
 */
function markAt(output: OutputLines, bytes: number, lines: number, before: Mark): Mark {
  const { from, bytes: all } = span(output);
  const share = Math.min(1, Math.max(0, (bytes - from) / all));
  return { bytes, lines, top: Math.max(before.top, lines - share * LAST_ROWS) };
}

/** What a record changes: the output, whether its pages are another output's, and whether the lines in view should be asked again. */
export interface Followed {
  output: OutputLines;
  /** The pages are another output's: drop them. */
  drop: boolean;
  /**
   * Lines may have changed in place: an aggregate was just made from the
   * whole file (its counts change until then), the output has fewer lines
   * than before at a later byte (the engine dropped it over the memory cap,
   * decision 79), or its partial counts were hidden ({@link isPartial}) and
   * are being counted again. A plain query's lines are asked again without
   * dropping them ({@link renew}); with no lines there are none to keep, and
   * the cap may be why ({@link pagesAfter}).
   */
  refresh: boolean;
  /**
   * A plain query's lines may be from another read of the file, which can have
   * been rewritten on disk since: a restarted engine makes the output again
   * (`'started'`), or an engine has just made it from the whole file
   * (`'whole'`), so its lines are final and a restart that wasn't seen here is
   * made up for. They're asked again, and the ones in view stay until the new
   * ones have come: they may be all there will be. Absent otherwise.
   */
  renew?: 'started' | 'whole';
  /**
   * The parse stopped with this record, or an engine that restarted parses
   * again after a stop. Absent when neither changed.
   */
  turned?: 'stopped' | 'resumed';
  /** The engine is down for good (`engine_down`): no page will come. Absent otherwise. */
  down?: true;
}

/**
 * @param output What the viewer has.
 * @param progress The newest `parse.progress`.
 * @returns What it has now.
 */
export function followOutput(output: OutputLines, progress: Progress | undefined): Followed {
  // Nothing is asked again of an engine that's down: what the viewer has is all there will be.
  const down = progress?.blocked === 'engine_down';
  const same = { output, drop: false, refresh: false, ...(down && { down }) };
  const id = progress?.id;
  if (progress === undefined) return same;
  if (id === undefined) {
    // An engine that has just started names no file: it makes the output again.
    if (progress.blocked !== undefined || output.made === 0) return same;
    return {
      ...same,
      output: { ...output, made: 0 },
      ...(!output.aggregate && output.count > 0 && { renew: 'started' }),
    };
  }
  const planId = progress.planId ?? NO_PLAN;
  if (output.retired.has(planId)) return same;
  const fresh = id !== output.id || planId !== output.planId;
  const retired =
    output.planId !== undefined && planId !== output.planId
      ? new Set([...output.retired, output.planId])
      : output.retired;
  const had: OutputLines = fresh ? { ...NO_OUTPUT, id, planId, retired } : output;
  const size = progress.size ?? had.size ?? progress.bytes;
  const pair = { bytes: progress.outputBytes, lines: progress.outputLines };
  const ahead = pair.bytes > had.last.bytes && pair.lines >= had.last.lines;
  const last = ahead ? pair : had.last;
  let marks = had.marks;
  if (ahead && marks === undefined && pair.lines > HALF_LINES) {
    // The anchor: where output line HALF_LINES is made, between the last pair and this one.
    const before = had.last;
    const from =
      before.bytes +
      ((HALF_LINES - before.lines) / (pair.lines - before.lines)) * (pair.bytes - before.bytes);
    const anchor: Mark = { bytes: from, lines: HALF_LINES, top: HALF_LINES };
    marks = [anchor, markAt({ ...had, size, marks: [anchor] }, pair.bytes, pair.lines, anchor)];
  } else if (ahead && marks !== undefined) {
    const before = marks.at(-1);
    if (before) marks = [...marks, markAt({ ...had, size }, pair.bytes, pair.lines, before)];
  }
  const count = Math.max(had.count, pair.lines);
  const stopped = progress.blocked !== undefined;
  const aggregate = had.aggregate || progress.aggregate === true;
  // From the record itself: over the cap its line count drops to 0, so it isn't ahead.
  // A count that was whole stays over a stop only when nothing was made since:
  // a stop's record repeats the last state's bytes, so one partway means the
  // count was being made again, whether or not that state was seen here.
  const whole = pair.bytes >= size || (had.done && (!aggregate || (stopped && pair.bytes === 0)));
  // A count that the viewer hears is whole only once the engine is down: the
  // lines it has are from before, so they're partial, and stay so.
  const done = whole && !(down && aggregate && !fresh && !had.done);
  const shrank = pair.bytes > had.last.bytes && pair.lines < had.last.lines;
  const settled = done && !had.done;
  const refresh =
    !down &&
    !fresh &&
    ((settled && (aggregate || count === 0)) || shrank || (isPartial(had) && !stopped));
  // A stop makes nothing: its record repeats the last state, or an engine's start.
  const made = stopped ? had.made : pair.bytes;
  const read = made < had.made ? 'started' : made >= size && had.made < size ? 'whole' : undefined;
  const renew = down || fresh || refresh || aggregate || count === 0 ? undefined : read;
  if (
    !fresh &&
    last === had.last &&
    marks === had.marks &&
    count === had.count &&
    size === had.size &&
    made === had.made &&
    done === had.done &&
    aggregate === had.aggregate &&
    stopped === had.stopped
  )
    return { ...same, refresh };
  return {
    output: {
      ...had,
      size,
      last,
      made,
      count,
      done,
      aggregate,
      stopped,
      ...(marks === undefined ? {} : { marks }),
    },
    drop: fresh,
    refresh,
    ...(renew && { renew }),
    ...(down && { down }),
    ...(stopped === had.stopped ? {} : { turned: stopped ? 'stopped' : 'resumed' }),
  };
}

/** What the viewer does with its pages after a record. */
export type PagesAfter = 'reset' | 'refresh' | 'renew' | 'keep';

/**
 * What the output viewer does with its pages after a record: drop them for
 * another output, ask the view again where lines changed in place, with the
 * old ones kept meanwhile where they may be right (`renew`), or keep them. And whether to ask one page anyway: an output with no lines that is
 * new or whole may have been dropped over the memory cap, as for an editor
 * that restarts after it was, and a page's reply says so. A stop asks too: its
 * record can still name the plan before, when the engine was already partway
 * through an aggregate, and only a reply says that (isoloop/web#508). The
 * lines aren't dropped to ask, since a plain query's stay. An engine that's
 * down for good would never answer, so no page is asked for here, and the
 * lines loaded stay.
 */
export function pagesAfter(next: Followed): { pages: PagesAfter; probe: boolean } {
  const pages = next.drop ? 'reset' : next.refresh ? 'refresh' : next.renew ? 'renew' : 'keep';
  return {
    pages,
    probe:
      !next.down && (next.turned === 'stopped' || (pages !== 'keep' && next.output.count === 0)),
  };
}

/** The scroll range's height: the lines' own, a row more for the scrollbar, or the full range past HALF_LINES. */
export const outputHeight = (output: OutputLines): number =>
  output.marks !== undefined ? MAX_SCROLL_PX : output.count === 0 ? 0 : (output.count + 1) * ROW_PX;

/**
 * The line at the viewport's top for a scroll offset, fractional (0 is the
 * first line's top). In the first half it's the offset over the row's
 * height. In the second half, past the last mark, it carries on at the rate
 * the second half has had so far, over lines not made yet, which show as
 * empty rows. Once the output is made from the whole file, the end of the
 * range shows its last screen.
 */
export function outputTopLine(output: OutputLines, scrollTop: number): number {
  const at = Math.max(0, scrollTop);
  const marks = output.marks;
  if (marks === undefined || at < HALF_PX) return at / ROW_PX;
  const room = MAX_SCROLL_PX - VIEW_PX;
  // An offset within the range's last pixel is its end: a browser can stop
  // an End key a fraction of a pixel short at large offsets.
  const end = at > room - 1 ? room : at;
  const { from, bytes } = span(output);
  const place = from + ((end - HALF_PX) / (room - HALF_PX)) * bytes;
  let lo = 0;
  let hi = marks.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((marks[mid]?.bytes ?? 0) <= place) lo = mid;
    else hi = mid - 1;
  }
  const a = marks[lo] ?? { bytes: from, lines: HALF_LINES, top: HALF_LINES };
  const b = marks[lo + 1];
  let line: number;
  if (b) {
    line = a.top + ((place - a.bytes) / (b.bytes - a.bytes)) * (b.top - a.top);
  } else {
    // Past the last mark: on at the second half's rate so far.
    const first = marks[0] ?? a;
    const rate = a.bytes > first.bytes ? (a.lines - first.lines) / (a.bytes - first.bytes) : 0;
    line = a.top + (place - a.bytes) * rate;
  }
  if (output.done) line = Math.min(line, Math.max(0, output.count - LAST_ROWS));
  return Math.max(0, line);
}
