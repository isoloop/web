// The entry. It loads only where the page's browser check passed
// (shared/browser-check.ts); otherwise the page's notice names what's missing.
import '../../../../shared/guard.ts';
import './page.css';
import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createEditorKernel } from './kernel.ts';
import type { MainThreadRemotes } from './main-thread.ts';
import { modesFrom } from './mode.ts';
import { startEditor, startEngine } from './parts.ts';
import { entriesOf, LOCAL_BASES, type RemoteBases } from './remotes.ts';
import { Shell } from './Shell.tsx';
import '../../../../shared/booted.ts';

const bases: RemoteBases = {
  editor: import.meta.env.VITE_EDITOR_REMOTE ?? LOCAL_BASES.editor,
  engine: import.meta.env.VITE_ENGINE_REMOTE ?? LOCAL_BASES.engine,
};
const entries = entriesOf(bases);
const modes = modesFrom(new URLSearchParams(location.search));
const kernel = createEditorKernel(entries);

// Imported on first use, so a page with both remotes in isolates never
// downloads Module Federation's runtime or Preact for the main thread.
let remotes: Promise<MainThreadRemotes> | undefined;
const mainThread = (): Promise<MainThreadRemotes> =>
  (remotes ??= import('./main-thread.ts')
    .then((m) => m.mainThreadRemotes(entries))
    .catch((e: unknown) => {
      // Not kept: a chunk that failed to load is tried again on the next call.
      remotes = undefined;
      throw e;
    }));

function App() {
  const [failure, setFailure] = useState<string>();
  const fail = useCallback(
    (part: string) => (e: unknown) => {
      console.error(e);
      setFailure(`The ${part} didn't start: ${e instanceof Error ? e.message : String(e)}`);
    },
    [],
  );
  const onSurface = useCallback(
    (surface: HTMLElement) => {
      startEngine(kernel, modes.engine, mainThread).catch(fail('engine'));
      startEditor(kernel, modes.editor, surface, mainThread).catch(fail('editor'));
    },
    [fail],
  );
  return <Shell kernel={kernel} modes={modes} onSurface={onSurface} failure={failure} />;
}

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(<App />);
