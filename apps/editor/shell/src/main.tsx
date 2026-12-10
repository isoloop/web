// The entry. It loads only where the page's browser check passed
// (shared/browser-check.ts); otherwise the page's notice names what's missing.
import '../../../../shared/guard.ts';
import './page.css';
import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createEditorKernel } from './kernel.ts';
import type { MainThreadRemotes } from './main-thread.ts';
import { modesFrom } from './mode.ts';
import { startParts } from './parts.ts';
import { basesFrom, entriesOf, type RemoteName } from './remotes.ts';
import { Shell, type Failures } from './Shell.tsx';
import '../../../../shared/booted.ts';

const entries = entriesOf(
  basesFrom({
    editor: import.meta.env.VITE_EDITOR_REMOTE,
    engine: import.meta.env.VITE_ENGINE_REMOTE,
  }),
);
const modes = modesFrom(new URLSearchParams(location.search));
const kernel = createEditorKernel(entries);

// E2E builds only (VITE_EDITOR_E2E=1, set by playwright.config.ts): the specs
// open files and crash the engine through the kernel, until the page has its
// own controls for both (tasks A6 and A7). Other builds drop this branch.
if (import.meta.env.VITE_EDITOR_E2E === '1')
  Object.assign(globalThis, { editorE2E: { kernel, topics: await import('editor-contracts') } });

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
  const [failures, setFailures] = useState<Failures>({});
  // Starts both parts once the surface is in the page; the cleanup stops them.
  // Each part keeps its own failure, so two failed parts both show.
  const onSurface = useCallback(
    (surface: HTMLElement) =>
      startParts(kernel, modes, surface, mainThread, (part: RemoteName, e: unknown) => {
        console.error(e);
        const message = `The ${part} didn't start: ${e instanceof Error ? e.message : String(e)}`;
        setFailures((f) => ({ ...f, [part]: message }));
      }),
    [],
  );
  return <Shell kernel={kernel} modes={modes} onSurface={onSurface} failures={failures} />;
}

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(<App />);
