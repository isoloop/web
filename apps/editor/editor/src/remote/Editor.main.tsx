// `./Editor`: the editor on the main thread. The shell loads it with the
// federation runtime's `loadRemote`, so `preact` is the shell's own copy
// through the share scope, and passes its kernel as the bus. The viewer's
// and the query box's stylesheets are adopted into the document while the
// editor is mounted.
import type { EditorBus } from 'editor-contracts/bus';
import {
  CURRENT,
  parseErrors,
  parseProgress,
  parseStats,
  query,
  resultsPage,
  type LineError,
  type Progress,
  type Stats,
} from 'editor-contracts';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { QUERY_CSS } from '../query/query-css.ts';
import type { PublishQuery } from '../query/QueryBox.tsx';
import { PAGE_TIMEOUT_MS, type RequestPage } from '../viewer/pages.ts';
import { VIEWER_CSS } from '../viewer/viewer-css.ts';
import { Editor } from './Editor.tsx';

/**
 * Renders the editor into `el`.
 * @param el Where to render.
 * @param bus The shell's kernel.
 * @returns Unmounts it.
 */
export function mountEditor(el: Element, bus: EditorBus): () => void {
  const useProgress = (): Progress | undefined => {
    const [progress, setProgress] = useState<Progress>();
    useEffect(
      () => bus.watch(parseProgress, (view) => setProgress(view.get(null)), { keys: [null] }),
      [],
    );
    return progress;
  };
  const useStats = (): Stats | undefined => {
    const [stats, setStats] = useState<Stats>();
    useEffect(
      () => bus.watch(parseStats, (view) => setStats(view.get(null)), { keys: [null] }),
      [],
    );
    return stats;
  };
  // From `earliest`, so a remounted editor lists the errors again; each names its file.
  const useErrors = (onError: (error: LineError) => void): void => {
    useEffect(
      () => bus.subscribe(parseErrors, (record) => onError(record.value), { from: 'earliest' }),
      [onError],
    );
  };
  const requestPage: RequestPage = (ask) =>
    bus.request(resultsPage, ask, { timeoutMs: PAGE_TIMEOUT_MS });
  const useRequestPage = (): RequestPage => requestPage;
  // Under `CURRENT`: `query` is compacted, and a keyless record would never be removed.
  const publishQuery: PublishQuery = (value) => bus.publish(query, value, { key: CURRENT });
  const usePublishQuery = (): PublishQuery => publishQuery;
  const sheets = [VIEWER_CSS, QUERY_CSS].map((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...sheets];
  render(
    <Editor
      where="main"
      useProgress={useProgress}
      useRequestPage={useRequestPage}
      useStats={useStats}
      useErrors={useErrors}
      usePublishQuery={usePublishQuery}
    />,
    el,
  );
  return () => {
    render(null, el);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => !sheets.includes(s));
  };
}
