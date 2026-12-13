// `./Editor.isolate`: the editor as an isolate, rendered through the Preact
// adapter and loaded by the shell's kernel with `src: 'mf:editor/Editor.isolate'`
// (decisions 7 and 16). Watched values are read-only: in a pool they're frozen.
// The viewer's and the query box's stylesheets go in with `ctx.styles`, as the
// CSP allows. The crash control ends its worker (`kernel.inspect().kill`), and
// the kernel restarts it; the block control reaches it on `part.block`.
import { defineIsolate, useIsolate, usePublish, useRequest, useWatch } from '@isoloop/preact';
import {
  BLOCK_MS,
  busy,
  CURRENT,
  parseErrors,
  parseProgress,
  parseStats,
  partBlock,
  query,
  resultsPage,
  type LineError,
} from 'editor-contracts';
import { useCallback, useEffect } from 'preact/hooks';
import { QUERY_CSS } from '../query/query-css.ts';
import type { PublishQuery } from '../query/QueryBox.tsx';
import { PAGE_TIMEOUT_MS, type RequestPage } from '../viewer/pages.ts';
import { VIEWER_CSS } from '../viewer/viewer-css.ts';
import { Editor } from './Editor.tsx';

const useProgress = () => useWatch(parseProgress, { key: null });
const useStats = () => useWatch(parseStats, { key: null });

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
  return useCallback((value) => publish(value, { key: CURRENT }), [publish]);
};

/**
 * Blocks the isolate's worker on `part.block` naming the editor (decisions 12
 * and 95). From `latest`, so a restarted editor never blocks on a record from
 * before.
 */
const useBlock = (): void => {
  const ctx = useIsolate();
  useEffect(
    () =>
      ctx.bus.subscribe(
        partBlock,
        (record) => {
          if (record.value.part === 'editor') busy(BLOCK_MS);
        },
        { from: 'latest' },
      ),
    [ctx],
  );
};

function Root() {
  const ctx = useIsolate();
  useEffect(() => ctx.styles(VIEWER_CSS), [ctx]);
  useEffect(() => ctx.styles(QUERY_CSS), [ctx]);
  return (
    <Editor
      where="isolate"
      useProgress={useProgress}
      useRequestPage={useRequestPage}
      useStats={useStats}
      useErrors={useErrors}
      usePublishQuery={usePublishQuery}
      useBlock={useBlock}
    />
  );
}

export default defineIsolate(Root);
