// Where the viewer's rows go. In an isolate the
// editor can't measure the page (isoloop's limits guide: no sizes, `scrollTop`
// only as the last `scroll` event brought it), so rows and the viewport have
// fixed heights, and these numbers are the CSS's (viewer-css.ts).

/** One row's height in CSS pixels; rows never wrap. */
export const ROW_PX = 20;
/** Rows the viewport shows. */
export const VIEW_ROWS = 30;
/** The viewport's height in CSS pixels. */
export const VIEW_PX = ROW_PX * VIEW_ROWS;
/**
 * Rows the file's last screen shows. The viewport always has a horizontal
 * scrollbar (viewer-css.ts), which takes up to a row's height off its
 * bottom where scrollbars aren't overlaid, so the last line sits one row up
 * and stays readable above it.
 */
export const LAST_ROWS = VIEW_ROWS - 1;
/** Rows rendered above and below the viewport, so a fast scroll finds them drawn. */
export const OVERSCAN = 20;
/**
 * The tallest the scrolled content gets. Firefox caps an element near 17.9
 * million pixels; a 200 MB file of 200-byte lines is a million rows, 20
 * million pixels. Which line an offset shows is lines.ts's.
 */
export const MAX_SCROLL_PX = 8_000_000;

export interface ViewWindow {
  /** The first line rendered, overscan included. */
  first: number;
  /** One past the last row rendered; rows from the line count on are empty. */
  end: number;
  /** The line at the viewport's top, 0-based. */
  shown: number;
  /** Where the rows' block starts, from the top of the scrolled content. */
  topPx: number;
}

/**
 * The rows to render with the fractional line `top` (lines.ts's `topLine`)
 * at the viewport's top, and where, for a viewport scrolled to `scrollTop`.
 * The rows run to the viewport's bottom and the overscan below it, past the
 * lines parsed so far if need be: those rows are drawn empty.
 */
export function viewAt(top: number, scrollTop: number): ViewWindow {
  const at = Math.max(0, top);
  const shown = Math.floor(at);
  const first = Math.max(0, shown - OVERSCAN);
  const end = shown + VIEW_ROWS + 1 + OVERSCAN;
  // The shown line's top lines up with the viewport's.
  const topPx = Math.max(0, scrollTop) - (at - shown) * ROW_PX - (shown - first) * ROW_PX;
  return { first, end, shown, topPx };
}
