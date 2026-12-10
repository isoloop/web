// Where the viewer is scrolled to, as the line at its top. Below the cap
// (geometry.ts) a scroll offset is that line's offset and nothing more is
// needed. Above it, an offset is scaled to a line by the current total, so
// a view left alone would slide down the file as a parse adds lines. The
// viewer holds the unscaled offset of its top line instead (`virtual`),
// changes it only when the user scrolls, and when the total moves asks the
// page to scroll to that line's new offset. The rows are drawn from
// `virtual` meanwhile, so nothing on screen moves.
import { toScroll, toVirtual } from './geometry.ts';

export interface Scroll {
  /** The viewport's scroll offset, as the last `scroll` event brought it. */
  top: number;
  /** Its horizontal offset, likewise. */
  left: number;
  /** The unscaled offset of the line at the top. */
  virtual: number;
  /** An offset the viewer asked the page to scroll to, until its `scroll` event comes. */
  pending?: number;
}

export const START: Scroll = { top: 0, left: 0, virtual: 0 };

/** Closer than this to an offset asked for, a `scroll` event is that scroll, not the user's. */
const SAME_PX = 2;

/**
 * After a `scroll` event: the viewer's own scroll keeps the line at the top;
 * any other scroll is the user's and takes the line its offset shows.
 */
export function scrolled(s: Scroll, top: number, left: number, total: number): Scroll {
  const own = s.pending !== undefined && Math.abs(top - s.pending) < SAME_PX;
  return { top, left, virtual: own ? s.virtual : toVirtual(top, total) };
}

/**
 * The offset to scroll to so the page shows the line at the top at its
 * offset for `total`, or `undefined` when it already does.
 */
export function correction(s: Scroll, total: number): number | undefined {
  const want = toScroll(s.virtual, total);
  return Math.abs(want - s.top) >= 1 ? want : undefined;
}

/** For another file: the line at the top is the one the offset shows now. */
export function rebase(s: Scroll, total: number): Scroll {
  return { top: s.top, left: s.left, virtual: toVirtual(s.top, total) };
}
