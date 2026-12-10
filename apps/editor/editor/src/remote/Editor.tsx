// The editor remote's root component, the same on the main thread and in an
// isolate (decision 7). Each entry passes the hooks it reads the bus with:
// `useWatch` and `useRequest` from `@isoloop/preact` in an isolate, the
// shell's kernel on the main thread. It shows where it runs, whether the
// engine is up, when the engine stopped because another tab holds the file,
// and the input viewer (A5a); the query box (A4) and the output viewer and
// panels (A5b) go here.
import type { Progress } from 'editor-contracts';
import { InputViewer } from '../viewer/InputViewer.tsx';
import type { ScrollPort } from '../viewer/InputViewer.tsx';
import type { RequestPage } from '../viewer/pages.ts';

/** Where the editor runs, from the entry that mounted it. */
export type Where = 'main' | 'isolate';

export type EditorProps = {
  where: Where;
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  useProgress: () => Progress | undefined;
  /** Asks for a `results.page` page; the function must be stable. */
  useRequestPage: () => RequestPage;
  /** Scrolls the input viewer's viewport to an offset. */
  useScrollPort: () => ScrollPort;
};

export function Editor({ where, useProgress, useRequestPage, useScrollPort }: EditorProps) {
  const progress = useProgress();
  const request = useRequestPage();
  const scrollPort = useScrollPort();
  return (
    <section class="editor" data-part="editor" data-where={where}>
      <h2>Editor</h2>
      <p>
        Running {where === 'main' ? 'on the main thread' : 'in an isolate'}. Engine:{' '}
        <output data-engine={progress ? 'ready' : 'waiting'} data-blocked={progress?.blocked}>
          {progress ? `ready, ${progress.lines} lines parsed` : 'waiting'}
        </output>
      </p>
      {progress?.blocked === 'open_elsewhere' && (
        <p role="alert">This file is open in another tab. Close it there to work on it here.</p>
      )}
      <InputViewer progress={progress} request={request} scrollPort={scrollPort} />
    </section>
  );
}
