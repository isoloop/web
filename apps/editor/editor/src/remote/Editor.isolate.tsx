// `./Editor.isolate`: the editor as an isolate, rendered through the Preact
// adapter and loaded by the shell's kernel with `src: 'mf:editor/Editor.isolate'`
// (decisions 7 and 16). Watched values are read-only: in a pool they're frozen.
// The viewer's stylesheet goes in with `ctx.styles`, as the CSP allows.
import { defineIsolate, useIsolate, useRequest, useWatch } from '@isoloop/preact';
import {
  parseErrors,
  parseProgress,
  parseStats,
  resultsPage,
  type LineError,
} from 'editor-contracts';
import { useCallback, useEffect } from 'preact/hooks';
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

function Root() {
  const ctx = useIsolate();
  useEffect(() => ctx.styles(VIEWER_CSS), [ctx]);
  return (
    <Editor
      where="isolate"
      useProgress={useProgress}
      useRequestPage={useRequestPage}
      useStats={useStats}
      useErrors={useErrors}
    />
  );
}

export default defineIsolate(Root);
