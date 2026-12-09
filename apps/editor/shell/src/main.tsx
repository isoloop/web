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
import { basesFrom, entriesOf } from './remotes.ts';
import { Shell } from './Shell.tsx';
import '../../../../shared/booted.ts';

const entries = entriesOf(
  basesFrom({
    editor: import.meta.env.VITE_EDITOR_REMOTE,
    engine: import.meta.env.VITE_ENGINE_REMOTE,
  }),
);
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
  // Starts both parts once the surface is in the page; the cleanup stops them,
  // including a part still loading when the shell unmounts.
  const onSurface = useCallback((surface: HTMLElement) => {
    let stopped = false;
    const fail = (part: string) => (e: unknown) => {
      if (stopped) return;
      console.error(e);
      setFailure(`The ${part} didn't start: ${e instanceof Error ? e.message : String(e)}`);
    };
    const parts = [
      startEngine(kernel, modes.engine, mainThread, fail('engine')).catch(fail('engine')),
      startEditor(kernel, modes.editor, surface, mainThread, fail('editor')).catch(fail('editor')),
    ];
    return () => {
      stopped = true;
      for (const part of parts) void part.then((stop) => stop?.());
    };
  }, []);
  return <Shell kernel={kernel} modes={modes} onSurface={onSurface} failure={failure} />;
}

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(<App />);
