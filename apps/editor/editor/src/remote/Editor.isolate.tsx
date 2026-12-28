// `./Editor.isolate`: the editor as an isolate, rendered through the Preact
// adapter and loaded by the shell's kernel with `src: 'mf:editor/Editor.isolate'`
// (decisions 7 and 16). Watched values are read-only: in a pool they're frozen.
// The viewer's and the query box's stylesheets go in with `ctx.styles`, as the
// CSP allows. The crash control ends its worker (`kernel.inspect().kill`), and
// the kernel restarts it; the block control reaches it on `part.block`.
// Its `config` says how it reads `parse.stats` (`?read=`, decisions 14 and
// 99): with `useWatch`, or with `useTopic` from `earliest`, so both start
// from the value the topic retains.
import {
  defineIsolate,
  useIsolate,
  usePublish,
  useRequest,
  useTopic,
  useWatch,
} from '@isoloop/preact';
import {
  CURRENT,
  parseErrors,
  parseProgress,
  parseStats,
  query,
  resultsPage,
  statsReaderOf,
  type LineError,
  type StatsReader,
} from 'editor-contracts';
import { useCallback, useEffect } from 'preact/hooks';
import { QUERY_CSS } from '../query/query-css.ts';
import type { PublishQuery } from '../query/QueryBox.tsx';
import { PAGE_TIMEOUT_MS, type RequestPage } from '../viewer/pages.ts';
import { VIEWER_CSS } from '../viewer/viewer-css.ts';
import { blockOnRequest } from './block.ts';
import { Editor } from './Editor.tsx';

const useProgress = () => useWatch(parseProgress, { key: null });
/** How the isolate editor reads `parse.stats`, by `?read=` (decision 99). Exported for its test. */
export const STATS_READERS = {
  watch: () => useWatch(parseStats, { key: null }),
  topic: () => useTopic(parseStats, { from: 'earliest' }),
} satisfies Record<StatsReader, () => unknown>;

/** From `earliest`, so a restarted editor lists the errors again; each names its file. */
const useErrors = (onError: (error: LineError) => void): void => {
  const ctx = useIsolate();
  useEffect(
    () => ctx.bus.subscribe(parseErrors, (record) => onError(record.value), { from: 'earliest' }),
    [ctx, onError],
  );
};

const useRequestPage = (): RequestPage => {
  const request = useRequest(resultsPage);
  return useCallback((ask) => request(ask, { timeoutMs: PAGE_TIMEOUT_MS }), [request]);
};

/** Under `CURRENT`: `query` is compacted, and a keyless record would never be removed. */
const usePublishQuery = (): PublishQuery => {
  const publish = usePublish(query);
  return useCallback((value, text) => publish({ ...value, text }, { key: CURRENT }), [publish]);
};

/** The query the editor before a restart published, which the output follows. */
const useSavedQuery = () => useWatch(query, { key: CURRENT });

/**
 * Blocks the isolate's worker on `part.block` naming the editor (decisions 12
 * and 95). From `latest`, so a restarted editor never blocks on a record from
 * before.
 */
const useBlock = (): void => {
  const ctx = useIsolate();
  useEffect(() => blockOnRequest(ctx.bus), [ctx]);
};

function Root() {
  const ctx = useIsolate();
  // The config is the isolate's for its life, so the hook never changes.
  const read = statsReaderOf(ctx.config);
  useEffect(() => ctx.styles(VIEWER_CSS), [ctx]);
  useEffect(() => ctx.styles(QUERY_CSS), [ctx]);
  return (
    <Editor
      where="isolate"
      read={read}
      useProgress={useProgress}
      useRequestPage={useRequestPage}
      useStats={STATS_READERS[read]}
      useErrors={useErrors}
      usePublishQuery={usePublishQuery}
      useSavedQuery={useSavedQuery}
      useBlock={useBlock}
    />
  );
}

export default defineIsolate(Root);
