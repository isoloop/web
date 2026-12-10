// `./Editor`: the editor on the main thread. The shell loads it with the
// federation runtime's `loadRemote`, so `preact` is the shell's own copy
// through the share scope, and passes its kernel as the bus. The viewer's
// stylesheet is adopted into the document while the editor is mounted.
import type { EditorBus } from 'editor-contracts/bus';
import { parseProgress, resultsPage, type Progress } from 'editor-contracts';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { ScrollPort } from '../viewer/InputViewer.tsx';
import { PAGE_TIMEOUT_MS, type RequestPage } from '../viewer/pages.ts';
import { VIEWER_CSS } from '../viewer/viewer-css.ts';
import { Editor } from './Editor.tsx';

/** On the main thread the viewer's viewport is scrolled directly. */
const scrollPort: ScrollPort = ({ port, top }) => {
  port.scrollTop = top;
};
const useScrollPort = (): ScrollPort => scrollPort;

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
  const requestPage: RequestPage = (ask) =>
    bus.request(resultsPage, ask, { timeoutMs: PAGE_TIMEOUT_MS });
  const useRequestPage = (): RequestPage => requestPage;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(VIEWER_CSS);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  render(
    <Editor
      where="main"
      useProgress={useProgress}
      useRequestPage={useRequestPage}
      useScrollPort={useScrollPort}
    />,
    el,
  );
  return () => {
    render(null, el);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
  };
}
