// `./Editor.isolate`: the editor as an isolate, rendered through the Preact
// adapter and loaded by the shell's kernel with `src: 'mf:editor/Editor.isolate'`
// (decisions 7 and 16). Watched values are read-only: in a pool they're frozen.
// The viewer's stylesheet goes in with `ctx.styles`, as the CSP allows.
import { defineIsolate, useIsolate, useRequest, useWatch } from '@isoloop/preact';
import { parseProgress, resultsPage } from 'editor-contracts';
import { useCallback, useEffect } from 'preact/hooks';
import { PAGE_TIMEOUT_MS, type RequestPage } from '../viewer/pages.ts';
import { VIEWER_CSS } from '../viewer/viewer-css.ts';
import { Editor } from './Editor.tsx';

const useProgress = () => useWatch(parseProgress, { key: null });

const useRequestPage = (): RequestPage => {
  const request = useRequest(resultsPage);
  return useCallback((ask) => request(ask, { timeoutMs: PAGE_TIMEOUT_MS }), [request]);
};

function Root() {
  const ctx = useIsolate();
  useEffect(() => ctx.styles(VIEWER_CSS), [ctx]);
  return <Editor where="isolate" useProgress={useProgress} useRequestPage={useRequestPage} />;
}

export default defineIsolate(Root);
