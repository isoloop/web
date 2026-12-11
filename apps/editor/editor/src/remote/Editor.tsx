// The editor remote's root component, the same on the main thread and in an
// isolate (decision 7). Each entry passes the hooks it reads the bus with:
// `useWatch` and `useRequest` from `@isoloop/preact` in an isolate, the
// shell's kernel on the main thread. It shows where it runs, whether the
// engine is up, why the engine stopped when it did (another tab holds the
// file, storage is full, or another error; decision 78), and the input
// viewer (A5a); the query box (A4) and the output viewer and panels (A5b)
// go here.
import type { Progress } from 'editor-contracts';
import { InputViewer } from '../viewer/InputViewer.tsx';
import type { RequestPage } from '../viewer/pages.ts';

/** What the page says for each code a stopped parse publishes on `parse.progress` (decision 78). */
export const BLOCKED_TEXT: Readonly<Record<NonNullable<Progress['blocked']>, string>> = {
  open_elsewhere: 'This file is open in another tab. Close it there to work on it here.',
  no_space:
    'Storage is full, so the parse stopped. Clearing stored files may free enough: then open the file again.',
  failed: 'The parse stopped on an error. Open the file again to start over.',
};

/** Where the editor runs, from the entry that mounted it. */
export type Where = 'main' | 'isolate';

export type EditorProps = {
  where: Where;
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  useProgress: () => Progress | undefined;
  /** Asks for a `results.page` page; the function must be stable. */
  useRequestPage: () => RequestPage;
};

export function Editor({ where, useProgress, useRequestPage }: EditorProps) {
  const progress = useProgress();
  const request = useRequestPage();
  return (
    <section class="editor" data-part="editor" data-where={where}>
      <h2>Editor</h2>
      <p>
        Running {where === 'main' ? 'on the main thread' : 'in an isolate'}. Engine:{' '}
        <output data-engine={progress ? 'ready' : 'waiting'} data-blocked={progress?.blocked}>
          {progress ? `ready, ${progress.lines} lines parsed` : 'waiting'}
        </output>
      </p>
      {progress?.blocked && <p role="alert">{BLOCKED_TEXT[progress.blocked]}</p>}
      <InputViewer progress={progress} request={request} />
    </section>
  );
}
