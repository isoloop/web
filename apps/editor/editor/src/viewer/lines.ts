// How many lines the viewer's list has, and when its pages are another
// file's (decision 85). Each `parse.progress` record carries the open file's
// id. While the id stays the same, as when an engine restarts and resumes,
// the viewer keeps its pages and never shortens the list, so the view stays
// where it was. A new id drops the pages and takes the new count, an empty
// file's 0 included. A record with no id, the one an engine publishes when it
// starts, changes nothing.
import type { Progress } from 'editor-contracts';

export interface Lines {
  /** The file the pages are of, once a record has named one. */
  id?: string;
  /** The list's length. */
  count: number;
}

export const NO_LINES: Lines = { count: 0 };

/**
 * @param lines What the viewer has.
 * @param progress The newest `parse.progress`.
 * @returns What it has now, and whether its pages are to be dropped.
 */
export function follow(
  lines: Lines,
  progress: Progress | undefined,
): { lines: Lines; drop: boolean } {
  const id = progress?.id;
  if (progress === undefined || id === undefined) return { lines, drop: false };
  if (id !== lines.id) return { lines: { id, count: progress.lines }, drop: true };
  if (progress.lines <= lines.count) return { lines, drop: false };
  return { lines: { id, count: progress.lines }, drop: false };
}
