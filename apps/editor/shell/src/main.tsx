// The entry. It loads only where the page's browser check passed
// (shared/browser-check.ts); otherwise the page's notice names what's missing.
import '../../../../shared/guard.ts';
import './page.css';
import { newFileId, parseProgress, resultsPage, type Progress } from 'editor-contracts';
import { holdResponder } from 'editor-contracts/bus';
import { StrictMode, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { watchDurability } from './durability.ts';
import { watchEngineReady } from './engine-ready.ts';
import { createFiles, type Current } from './files.ts';
import generatorSrc from './generator.ts?isolate';
import { createEditorKernel } from './kernel.ts';
import { webLocks } from './locks.ts';
import { OpenFiles } from './OpenFiles.tsx';
import { isStoredAt, opfsRoot, sweepLeftovers } from './storage.ts';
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
// Before anything else, so the one-time event is never missed.
const durability = watchDurability(kernel);
// Before the engine starts, so its first record is heard.
const engineReady = watchEngineReady(kernel);
// With the engine on the main thread, the host answers `results.page`
// (decisions 70 and 71). The responder reads from `latest`, so it's
// registered here, before the editor isolate starts and asks, and once: the
// engine attaches its handler when it loads, and requests wait for it.
const held = modes.engine === 'main' ? [holdResponder(kernel, resultsPage)] : [];
const locks = webLocks();
// OPFS, where the page has it (decision 28). Output and part-written files
// left by tabs that have closed or crashed go at once (decision 77).
const opfs = await opfsRoot();
if (opfs)
  void sweepLeftovers(opfs, locks).catch((e: unknown) =>
    console.warn('Files left by closed tabs were not removed:', e),
  );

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

/** The engine's newest progress, watched on the kernel (decision 10). */
function useProgress(): Progress | undefined {
  const [progress, setProgress] = useState<Progress>();
  useEffect(
    () => kernel.watch(parseProgress, (view) => setProgress(view.get(null)), { keys: [null] }),
    [],
  );
  return progress;
}

function App() {
  const [failures, setFailures] = useState<Failures>({});
  const [current, setCurrent] = useState<Current>();
  const files = useMemo(
    () =>
      createFiles({
        kernel,
        locks,
        generatorSrc,
        newId: newFileId,
        onOpen: setCurrent,
        ...(opfs && { isStored: (path: string) => isStoredAt(opfs, path) }),
      }),
    [],
  );
  const ready = useSyncExternalStore(
    (fn) => engineReady.subscribe(fn),
    () => engineReady.get(),
  );
  // Starts both parts once the surface is in the page; the cleanup stops them.
  // Each part keeps its own failure, so two failed parts both show.
  const onSurface = useCallback(
    (surface: HTMLElement) =>
      startParts(
        kernel,
        modes,
        surface,
        mainThread,
        (part: RemoteName, e: unknown) => {
          console.error(e);
          const message = `The ${part} didn't start: ${e instanceof Error ? e.message : String(e)}`;
          setFailures((f) => ({ ...f, [part]: message }));
        },
        held,
      ),
    [],
  );
  return (
    <Shell
      build="isoloop"
      where={modes}
      useProgress={useProgress}
      onSurface={onSurface}
      failures={failures}
      openSize={current?.size}
      durability={durability}
      files={
        <OpenFiles
          files={files}
          root={opfs}
          locks={locks}
          current={current}
          canKeep={opfs !== undefined && modes.engine === 'isolate'}
          engineReady={ready}
        />
      }
    />
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
