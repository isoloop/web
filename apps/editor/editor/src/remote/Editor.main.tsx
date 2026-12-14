// `./Editor`: the editor on the main thread. The shell loads it with the
// federation runtime's `loadRemote`, so `preact` is the shell's own copy
// through the share scope. In the Isoloop build it passes its kernel as the
// bus (`mountEditor`); in the native builds, which have no bus, a plain store
// of the same values (`mountNativeEditor`, decision 68). The viewer's and the
// query box's stylesheets are adopted into the document while the editor is
// mounted.
import type { EditorBus } from 'editor-contracts/bus';
import type { EditorSource, Watched } from 'editor-contracts/editor-source';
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
import { Editor, type EditorProps } from './Editor.tsx';

/** The hooks the editor reads with, as each entry passes them. */
type Hooks = Omit<EditorProps, 'where'>;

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
  return mountWith(el, {
    useProgress,
    useRequestPage,
    useStats,
    useErrors,
    usePublishQuery,
  });
}

/** A hook that reads a {@link Watched} value. */
function watchedHook<T>(watched: Watched<T>): () => T | undefined {
  return () => {
    const [value, setValue] = useState(() => watched.get());
    useEffect(() => {
      setValue(watched.get());
      return watched.subscribe(() => setValue(watched.get()));
    }, []);
    return value;
  };
}

/**
 * Renders the editor into `el` in a native build (decisions 8 and 68): no
 * bus, and no watchers; it reads the shell's store.
 * @param el Where to render.
 * @param source The engine's values and calls, as the shell keeps them.
 * @returns Unmounts it.
 */
export function mountNativeEditor(el: Element, source: EditorSource): () => void {
  const useErrors = (onError: (error: LineError) => void): void => {
    useEffect(() => source.errors(onError), [onError]);
  };
  const requestPage: RequestPage = (ask) => source.page(ask);
  const publishQuery: PublishQuery = (value) => source.query(value);
  return mountWith(el, {
    useProgress: watchedHook(source.progress),
    useStats: watchedHook(source.stats),
    useErrors,
    useRequestPage: () => requestPage,
    usePublishQuery: () => publishQuery,
  });
}

function mountWith(el: Element, hooks: Hooks): () => void {
  const sheets = [VIEWER_CSS, QUERY_CSS].map((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...sheets];
  render(<Editor where="main" {...hooks} />, el);
  return () => {
    render(null, el);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => !sheets.includes(s));
  };
}
