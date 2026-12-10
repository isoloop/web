// Where the viewer's rows go, from the scroll offset alone. In an isolate the
// editor can't measure the page (isoloop's limits guide: no sizes, `scrollTop`
// only as the last `scroll` event brought it), so rows and the viewport have
// fixed heights, and these numbers are the CSS's (viewer-css.ts).

/** One row's height in CSS pixels; rows never wrap. */
export const ROW_PX = 20;
/** Rows the viewport shows. */
export const VIEW_ROWS = 30;
/** The viewport's height in CSS pixels. */
export const VIEW_PX = ROW_PX * VIEW_ROWS;
/** Rows rendered above and below the viewport, so a fast scroll finds them drawn. */
export const OVERSCAN = 20;
/**
 * The tallest the scrolled content gets. Firefox caps an element near 17.9
 * million pixels; a 200 MB file of 200-byte lines is a million rows, 20
 * million pixels. Past this height a scroll offset is scaled to a line.
 */
export const MAX_SCROLL_PX = 8_000_000;

export interface ViewWindow {
  /** The scrolled content's height. */
  heightPx: number;
  /** The first line rendered, overscan included. */
  first: number;
  /** One past the last line rendered. */
  end: number;
  /** Where the rows' block starts, from the top of the scrolled content. */
  topPx: number;
}

/**
 * The lines to render at a scroll offset, and where. Below
 * {@link MAX_SCROLL_PX} a line sits at `line * ROW_PX`; above it the offset
 * is scaled, so the last line still comes into view at the bottom.
 * @param scrollTop The viewport's scroll offset.
 * @param total Lines there are.
 */
export function viewAt(scrollTop: number, total: number): ViewWindow {
  const lines = Math.max(0, Math.floor(total));
  const full = lines * ROW_PX;
  const heightPx = Math.min(full, MAX_SCROLL_PX);
  const room = Math.max(0, heightPx - VIEW_PX);
  const top = Math.min(Math.max(0, scrollTop), room);
  // The offset into the unscaled content: equal to `top` below the cap.
  const virtual = room === 0 ? 0 : (top / room) * Math.max(0, full - VIEW_PX);
  const firstShown = Math.min(Math.floor(virtual / ROW_PX), lines);
  const first = Math.max(0, firstShown - OVERSCAN);
  const end = Math.min(lines, firstShown + VIEW_ROWS + 1 + OVERSCAN);
  // The shown line's top lines up with where the viewport is.
  const topPx = top - (virtual - firstShown * ROW_PX) - (firstShown - first) * ROW_PX;
  return { heightPx, first, end, topPx };
}

/**
 * The scroll offset that shows `line` at the top: the inverse of
 * {@link viewAt}, for tests and for jumping to a line.
 */
export function scrollTopFor(line: number, total: number): number {
  const full = Math.max(0, total) * ROW_PX;
  const heightPx = Math.min(full, MAX_SCROLL_PX);
  const room = Math.max(0, heightPx - VIEW_PX);
  const fullRoom = Math.max(0, full - VIEW_PX);
  if (fullRoom === 0) return 0;
  const virtual = Math.min(line * ROW_PX, fullRoom);
  return (virtual / fullRoom) * room;
}
