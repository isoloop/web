// `./Editor`: the editor on the main thread. The shell loads it with the
// federation runtime's `loadRemote`, so `preact` is the shell's own copy
// through the share scope, and passes its kernel as the bus.
import type { EditorBus } from 'editor-contracts/bus';
import { parseProgress } from 'editor-contracts';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { ParseProgress } from '../../../engine/src/contract/engine.ts';
import { Editor } from './Editor.tsx';

/**
 * Renders the editor into `el`.
 * @param el Where to render.
 * @param bus The shell's kernel.
 * @returns Unmounts it.
 */
export function mountEditor(el: Element, bus: EditorBus): () => void {
  const useProgress = (): ParseProgress | undefined => {
    const [progress, setProgress] = useState<ParseProgress>();
    useEffect(
      () => bus.watch(parseProgress, (view) => setProgress(view.get(null)), { keys: [null] }),
      [],
    );
    return progress;
  };
  render(<Editor where="main" useProgress={useProgress} />, el);
  return () => render(null, el);
}
