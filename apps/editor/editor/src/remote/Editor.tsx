// The editor remote's root component, the same on the main thread and in an
// isolate (decision 7). Each entry passes the hooks it reads the bus with:
// `useWatch` and `useRequest` from `@isoloop/preact` in an isolate, the
// shell's kernel on the main thread. It shows where it runs, whether the
// engine is up or stopped for good, why the engine stopped when it did
// (another tab holds the file, storage is full, another error, or it's down
// for good; decision 78), the input viewer (A5a), the query box's input (A4b),
// and the output viewer, the summary and the error list (A5b).
import type { LineError, Progress, Query, Stats, StatsReader } from 'editor-contracts';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import {
  addError,
  addProgress,
  MISSED_AFTER_MS,
  missedNote,
  missingFirst,
  NO_ERRORS,
  parseDone,
  shownErrors,
} from '../panels/errors.ts';
import { blockedText, engineState } from '../panels/blocked.ts';
import { ErrorList } from '../panels/ErrorList.tsx';
import { useShown } from '../panels/shown.ts';
import { Summary } from '../panels/Summary.tsx';
import { InputViewer } from '../viewer/InputViewer.tsx';
import { OutputViewer } from '../viewer/OutputViewer.tsx';
import { QueryBox, type PublishQuery } from '../query/QueryBox.tsx';
import type { RequestPage } from '../viewer/pages.ts';

/** Where the editor runs, from the entry that mounted it. */
export type Where = 'main' | 'isolate';

export type EditorProps = {
  where: Where;
  /**
   * How `useStats` reads `parse.stats` (`?read=`, decision 99), in an
   * isolate only. The summary then shows how many values the reader handed it.
   */
  read?: StatsReader;
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  useProgress: () => Progress | undefined;
  /** Asks for a `results.page` page; the function must be stable. */
  useRequestPage: () => RequestPage;
  /** The engine's newest `parse.stats`, or `undefined` before it has one. */
  useStats: () => Stats | undefined;
  /** Calls `onError` with each `parse.errors` record, from `earliest`; `onError` is stable. */
  useErrors: (onError: (error: LineError) => void) => void;
  /** Puts a plan on `query` under `CURRENT`; the function must be stable. */
  usePublishQuery: () => PublishQuery;
  /**
   * The newest `query` record, or `undefined` while there is none, for an
   * editor that restarted. In an isolate only: on the main thread an editor
   * comes back with a reload, which empties the topic.
   */
  useSavedQuery?: () => Query | undefined;
  /**
   * Listens for the block control while the editor is mounted, and blocks
   * the thread it runs on (decision 12): `part.block` in the Isoloop build
   * (decision 95), the shell's call in the native builds.
   */
  useBlock: () => void;
};

const noSavedQuery = (): undefined => undefined;

export function Editor({
  where,
  read,
  useProgress,
  useRequestPage,
  useStats,
  useErrors,
  usePublishQuery,
  useSavedQuery = noSavedQuery,
  useBlock,
}: EditorProps) {
  useBlock();
  const progress = useProgress();
  const publishQuery = usePublishQuery();
  const savedQuery = useSavedQuery();
  const request = useRequestPage();
  const stats = useStats();
  const statsShown = useShown(read !== undefined, stats, progress?.id);
  const [errors, setErrors] = useState(NO_ERRORS);
  useErrors(useCallback((error: LineError) => setErrors((list) => addError(list, error)), []));
  useEffect(() => setErrors((list) => addProgress(list, progress?.id)), [progress]);
  const shown = useMemo(() => shownErrors(errors), [errors]);
  // The parse reached the file's end: a list short of its first errors then is missing some.
  const short = missingFirst(shown.length, stats?.errors, parseDone(progress));
  const [missed, setMissed] = useState(false);
  const note = useMemo(() => missedNote(MISSED_AFTER_MS, setMissed), []);
  useEffect(() => note.stop, [note]);
  // A new error or another file starts the wait again (missedNote).
  useEffect(() => note.update(short, progress?.id, shown), [note, short, progress?.id, shown]);
  const blocked = blockedText(progress);
  const engine = engineState(progress);
  return (
    <div class="editor" data-part="editor" data-where={where} data-read={read}>
      <h2>Editor</h2>
      <p>
        Running {where === 'main' ? 'on the main thread' : 'in an isolate'}. Engine:{' '}
        <output data-engine={engine} data-blocked={progress?.blocked}>
          {progress ? `${engine}, ${progress.lines} lines parsed` : engine}
        </output>
      </p>
      {blocked && <p role="alert">{blocked}</p>}
      <QueryBox publish={publishQuery} saved={savedQuery} compositions={where === 'main'} />
      <InputViewer progress={progress} request={request} />
      <OutputViewer progress={progress} request={request} />
      <div class="panels">
        <Summary stats={stats} {...(read && { shown: statsShown })} />
        <ErrorList errors={shown} total={stats?.errors} missed={missed} />
      </div>
    </div>
  );
}
