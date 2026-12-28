// The count of `parse.stats` values the isolate editor's reader handed it
// (decision 99): `useWatch` or `useTopic`, whichever `?read=` picked. Each
// new value the reader returns counts once, the one the topic retains
// included. The count is per file: it starts again at 0 when the newest
// progress names another file id. `parse.stats` carries no file id, so at a
// file change a value or two can fall on either side.
import type { Stats } from 'editor-contracts';
import { useEffect, useState } from 'preact/hooks';

export type Shown = {
  /** The file id the count is for, once progress has named one. */
  readonly file: string | undefined;
  /** The last value counted, so a render with the same value doesn't count it again. */
  readonly last: Stats | undefined;
  readonly n: number;
};

export const NONE_SHOWN: Shown = { file: undefined, last: undefined, n: 0 };

/**
 * The count after a render that read `stats` with `file` as the newest
 * progress's file id. It starts again only when a known file id changes to
 * another: the first id after none keeps the count, so the value the topic
 * retains still counts when it comes before the first progress.
 */
export function nextShown(state: Shown, stats: Stats | undefined, file: string | undefined): Shown {
  const other = file !== undefined && state.file !== undefined && file !== state.file;
  const base: Shown = other ? { ...NONE_SHOWN, last: state.last } : state;
  const counted = stats !== undefined && stats !== base.last;
  if (!counted && !other && file === state.file) return state;
  return {
    file: file ?? base.file,
    last: stats ?? base.last,
    n: base.n + (counted ? 1 : 0),
  };
}

/**
 * The count, kept while the editor is mounted: a restarted editor starts at
 * 0. Off, it never sets state, so an editor that doesn't count (on the main
 * thread) renders no more often than before.
 */
export function useShown(on: boolean, stats: Stats | undefined, file: string | undefined): number {
  const [shown, setShown] = useState(NONE_SHOWN);
  useEffect(() => {
    if (on) setShown((s) => nextShown(s, stats, file));
  }, [on, stats, file]);
  return shown.n;
}
