// Where the viewer is scrolled to, as the last `scroll` event brought it.
// The viewer never moves the scroll offset itself (decision 86): which line
// an offset shows is lines.ts's, and stays the same once that part of the
// file is parsed.

export interface Scroll {
  top: number;
  left: number;
}

/** A new file's viewport starts at its top (decision 87). */
export const START: Scroll = { top: 0, left: 0 };
