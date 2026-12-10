// `./Editor.isolate`: the editor as an isolate, rendered through the Preact
// adapter and loaded by the shell's kernel with `src: 'mf:editor/Editor.isolate'`
// (decisions 7 and 16). Watched values are read-only: in a pool they're frozen.
// The viewer's stylesheet goes in with `ctx.styles`, as the CSP allows.
import { defineIsolate, useHost, useIsolate, useRequest, useWatch } from '@isoloop/preact';
import { parseProgress, resultsPage } from 'editor-contracts';
import { useCallback, useEffect } from 'preact/hooks';
import type { ScrollPort } from '../viewer/InputViewer.tsx';
import { PAGE_TIMEOUT_MS, type RequestPage } from '../viewer/pages.ts';
import { VIEWER_CSS } from '../viewer/viewer-css.ts';
import { Editor } from './Editor.tsx';

const useProgress = () => useWatch(parseProgress, { key: null });

const useRequestPage = (): RequestPage => {
  const request = useRequest(resultsPage);
  return useCallback((ask) => request(ask, { timeoutMs: PAGE_TIMEOUT_MS }), [request]);
};

/**
 * An isolate can't set `scrollTop`, so the page scrolls the mark, placed at
 * the offset wanted, into view at the viewport's nearest edge. Only upward:
 * below the viewport `nearest` would line up the mark's bottom, not its top.
 * The viewer asks to scroll up as a file grows, the one case it needs.
 */
const useScrollPort = (): ScrollPort => {
  const host = useHost();
  return useCallback(
    ({ mark, top, from }) => {
      if (top > from) return;
      host.scrollIntoView(mark, { block: 'nearest', inline: 'nearest' }).catch((e: unknown) => {
        console.error('The viewer could not keep its line in view:', e);
      });
    },
    [host],
  );
};

function Root() {
  const ctx = useIsolate();
  useEffect(() => ctx.styles(VIEWER_CSS), [ctx]);
  return (
    <Editor
      where="isolate"
      useProgress={useProgress}
      useRequestPage={useRequestPage}
      useScrollPort={useScrollPort}
    />
  );
}

export default defineIsolate(Root);
