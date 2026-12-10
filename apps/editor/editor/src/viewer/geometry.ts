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

/** The content's full height, unscaled, and the room the viewport scrolls in, scaled or not. */
function sizes(total: number): {
  lines: number;
  full: number;
  heightPx: number;
  room: number;
  fullRoom: number;
} {
  const lines = Math.max(0, Math.floor(total));
  const full = lines * ROW_PX;
  const heightPx = Math.min(full, MAX_SCROLL_PX);
  return {
    lines,
    full,
    heightPx,
    room: Math.max(0, heightPx - VIEW_PX),
    fullRoom: Math.max(0, full - VIEW_PX),
  };
}

/** Whether the content is past {@link MAX_SCROLL_PX}, so scroll offsets are scaled to lines. */
export const isScaled = (total: number): boolean => total * ROW_PX > MAX_SCROLL_PX;

/**
 * The offset into the unscaled content (`line * ROW_PX` at a line's top)
 * that a scroll offset shows. Equal to the scroll offset below the cap.
 */
export function toVirtual(scrollTop: number, total: number): number {
  const { room, fullRoom } = sizes(total);
  if (room === 0) return 0;
  const top = Math.min(Math.max(0, scrollTop), room);
  return (top / room) * fullRoom;
}

/** The scroll offset that shows an unscaled offset at the top: the inverse of {@link toVirtual}. */
export function toScroll(virtual: number, total: number): number {
  const { room, fullRoom } = sizes(total);
  if (fullRoom === 0) return 0;
  return (Math.min(Math.max(0, virtual), fullRoom) / fullRoom) * room;
}

/**
 * The lines to render with the unscaled offset `virtual` at the top of the
 * viewport, placed against where the viewport really is, `scrollTop`. The
 * two agree once the page has scrolled to {@link toScroll}(virtual); until
 * then the rows still show at the right place, so a total that grows past
 * the cap never moves the view (the viewer holds `virtual` while it does).
 * @param virtual The unscaled offset of the viewport's top.
 * @param scrollTop The viewport's scroll offset.
 * @param total Lines there are.
 */
export function viewFrom(virtual: number, scrollTop: number, total: number): ViewWindow {
  const { lines, heightPx, room, fullRoom } = sizes(total);
  const top = Math.min(Math.max(0, scrollTop), room);
  const at = Math.min(Math.max(0, virtual), fullRoom);
  const firstShown = Math.min(Math.floor(at / ROW_PX), lines);
  const first = Math.max(0, firstShown - OVERSCAN);
  const end = Math.min(lines, firstShown + VIEW_ROWS + 1 + OVERSCAN);
  // The shown line's top lines up with where the viewport is.
  const topPx = top - (at - firstShown * ROW_PX) - (firstShown - first) * ROW_PX;
  return { heightPx, first, end, topPx };
}

/**
 * The lines to render at a scroll offset, and where. Below
 * {@link MAX_SCROLL_PX} a line sits at `line * ROW_PX`; above it the offset
 * is scaled, so the last line still comes into view at the bottom.
 * @param scrollTop The viewport's scroll offset.
 * @param total Lines there are.
 */
export function viewAt(scrollTop: number, total: number): ViewWindow {
  return viewFrom(toVirtual(scrollTop, total), scrollTop, total);
}

/**
 * The scroll offset that shows `line` at the top: the inverse of
 * {@link viewAt}, for tests and for jumping to a line.
 */
export function scrollTopFor(line: number, total: number): number {
  return toScroll(line * ROW_PX, total);
}
