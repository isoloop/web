// The editor remote's root component, the same on the main thread and in an
// isolate (decision 7). Each entry passes the hook it reads the engine's
// progress with: `useWatch` from `@isoloop/preact` in an isolate, a watch on
// the shell's kernel on the main thread. For now (A1) it shows where it runs
// and whether the engine is up; the query box (A4) and the viewers (A5a, A5b)
// go here.
import type { ParseProgress } from '../../../engine/src/contract/engine.ts';

/** Where the editor runs, from the entry that mounted it. */
export type Where = 'main' | 'isolate';

export type EditorProps = {
  where: Where;
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  useProgress: () => ParseProgress | undefined;
};

export function Editor({ where, useProgress }: EditorProps) {
  const progress = useProgress();
  return (
    <section class="editor" data-part="editor" data-where={where}>
      <h2>Editor</h2>
      <p>
        Running {where === 'main' ? 'on the main thread' : 'in an isolate'}. Engine:{' '}
        <output data-engine={progress ? 'ready' : 'waiting'}>
          {progress ? `ready, ${progress.lines} lines parsed` : 'waiting'}
        </output>
      </p>
    </section>
  );
}
