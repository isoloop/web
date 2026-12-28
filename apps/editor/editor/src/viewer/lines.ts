// What the viewer knows of the open file, and which line a scroll offset
// shows (decisions 85, 86 and 87).
//
// Each `parse.progress` record carries the open file's `id` and `size`, and
// is an exact pair of bytes and lines at a line boundary. While the id stays
// the same, as when an engine restarts and resumes, the viewer keeps its
// pages and never shortens the list. A new id drops the pages and starts
// again, an empty file's 0 included. A record with no id, the one an engine
// publishes when it starts, changes nothing.
//
// The scroll range follows bytes, not lines: its height is set once per
// file, from the first record past byte 0, as the lines that file would have
// at that rate, and never changes. Unless that record covers the whole file,
// the rate is a sample, so the height is at least a viewport plus a pixel
// for every 30 bytes: a pixel then passes at most a screen of lines, however
// short the lines the sample missed. A scroll offset is a place in the file's
// bytes, and the marks the records leave, `(bytes, lines)`, turn it into a
// line by linear steps between them. A mark is only ever added past the last
// one, so an offset under a mark shows the same line however the file grows,
// and the page's scroll offset never has to move. Past the last mark the line
// is a guess at the average rate so far, and can move when the next mark comes.
import type { Progress } from 'editor-contracts';
import { LAST_ROWS, MAX_SCROLL_PX, ROW_PX, VIEW_PX, VIEW_ROWS } from './geometry.ts';

/** A place in the file where the line count is known, and the top line an offset there shows. */
export interface Mark {
  bytes: number;
  lines: number;
  /**
   * The line at the viewport's top for this place, fractional: `lines`
   * less the share of a screen the place is down the file, so the first
   * mark shows line 0 at the top and the file's end shows its last screen.
   * Never below the mark before, so the mapping only goes down the file.
   */
  top: number;
}

export interface Lines {
  /** The file the pages are of, once a record has named one. */
  id?: string;
  /** The list's length: lines parsed so far. */
  count: number;
  /** The file's size in bytes, from the records. */
  size?: number;
  /** The scroll range's height in pixels, once a record past byte 0 sets it. */
  heightPx?: number;
  /** From `(0, 0)`, in order of bytes. */
  marks: readonly Mark[];
}

const ORIGIN: Mark = { bytes: 0, lines: 0, top: 0 };

export const NO_LINES: Lines = { count: 0, marks: [ORIGIN] };

/**
 * Bytes a pixel of the range may pass: a line is at least a byte, so a pixel
 * passes at most a screen of lines.
 */
export const MAX_BYTES_PER_PX = VIEW_ROWS;

/**
 * The scroll range's height for a file of `size` bytes, from one record's
 * rate: the lines the file would have at that rate, and at least a viewport
 * plus a pixel for every `MAX_BYTES_PER_PX` bytes, at most `MAX_SCROLL_PX`.
 */
export function heightFor(size: number, bytes: number, lines: number): number {
  const estimate = Math.max(lines, Math.round((size * lines) / bytes)) * ROW_PX;
  // A record that covers the whole file is exact; otherwise the rate is a sample.
  const least = bytes >= size ? 0 : VIEW_PX + Math.ceil(size / MAX_BYTES_PER_PX);
  return Math.min(Math.max(estimate, least), MAX_SCROLL_PX);
}

function markAt(size: number, bytes: number, lines: number, before: Mark): Mark {
  const share = size === 0 ? 1 : Math.min(1, bytes / size);
  return { bytes, lines, top: Math.max(before.top, lines - share * LAST_ROWS, 0) };
}

/**
 * @param lines What the viewer has.
 * @param progress The newest `parse.progress`.
 * @returns What it has now, and whether its pages are another file's.
 */
export function follow(
  lines: Lines,
  progress: Progress | undefined,
): { lines: Lines; drop: boolean } {
  const id = progress?.id;
  if (progress === undefined || id === undefined) return { lines, drop: false };
  const fresh = id !== lines.id;
  const had = fresh ? { ...NO_LINES, id } : lines;
  const size = progress.size ?? had.size ?? progress.bytes;
  const last = had.marks.at(-1) ?? ORIGIN;
  const marks =
    progress.bytes > last.bytes && progress.lines >= last.lines
      ? [...had.marks, markAt(size, progress.bytes, progress.lines, last)]
      : had.marks;
  const heightPx =
    had.heightPx ??
    (progress.bytes > 0 && progress.lines > 0
      ? heightFor(size, progress.bytes, progress.lines)
      : undefined);
  const count = Math.max(had.count, progress.lines);
  if (
    !fresh &&
    marks === had.marks &&
    count === had.count &&
    heightPx === had.heightPx &&
    size === had.size
  )
    return { lines, drop: false };
  return {
    lines: { id, count, size, marks, ...(heightPx === undefined ? {} : { heightPx }) },
    drop: fresh,
  };
}

/** The whole file is parsed: the last mark is at its end. */
export const isDone = (lines: Lines): boolean =>
  lines.size !== undefined && (lines.marks.at(-1)?.bytes ?? 0) >= lines.size;

/** The room the viewport scrolls in. */
export const roomOf = (lines: Lines): number => Math.max(0, (lines.heightPx ?? 0) - VIEW_PX);

/**
 * The line at the viewport's top for a scroll offset, fractional (0 is the
 * first line's top). Past the last mark it carries on at the file's average
 * rate so far, over lines not parsed yet, which show as empty rows. Once the
 * file is parsed, the end of the range shows its last screen.
 */
export function topLine(lines: Lines, scrollTop: number): number {
  const room = roomOf(lines);
  const size = lines.size ?? 0;
  if (size === 0) return 0;
  // No room: a whole-file first record gave the lines' own height, a
  // viewport or less. Where a horizontal scrollbar takes room, the page can
  // still scroll that height a few pixels; the rows follow them one for one,
  // so the last line shows whole above the scrollbar.
  if (room === 0)
    return Math.min(Math.max(0, scrollTop) / ROW_PX, Math.max(0, lines.count - LAST_ROWS));
  // An offset within the range's last pixel is its end: a browser can stop
  // an End key a fraction of a pixel short at large offsets.
  const at = scrollTop > room - 1 ? room : Math.max(0, scrollTop);
  const place = (at / room) * size;
  const marks = lines.marks;
  // The last mark at or before the place: marks are in order of bytes.
  let lo = 0;
  let hi = marks.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((marks[mid]?.bytes ?? 0) <= place) lo = mid;
    else hi = mid - 1;
  }
  const a = marks[lo] ?? ORIGIN;
  const b = marks[lo + 1];
  let line: number;
  if (b) {
    line = a.top + ((place - a.bytes) / (b.bytes - a.bytes)) * (b.top - a.top);
  } else {
    // Past the last mark: on at the average rate so far.
    line = a.bytes === 0 ? 0 : a.top + (place - a.bytes) * (a.lines / a.bytes);
  }
  if (isDone(lines)) line = Math.min(line, Math.max(0, lines.count - LAST_ROWS));
  return Math.max(0, line);
}
