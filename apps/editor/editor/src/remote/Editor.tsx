// The editor remote's root component, the same on the main thread and in an
// isolate (decision 7). Each entry passes the hook it reads the engine's
// progress with: `useWatch` from `@isoloop/preact` in an isolate, a watch on
// the shell's kernel on the main thread. For now it shows where it runs,
// whether the engine is up, and why the engine stopped when it did: another
// tab holds the file, storage is full, or another error (decision 78); the
// query box (A4) and the viewers (A5a, A5b) go here.
import type { Progress } from 'editor-contracts';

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
};

export function Editor({ where, useProgress }: EditorProps) {
  const progress = useProgress();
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
    </section>
  );
}
