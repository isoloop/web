// The entry. It loads only where the page's browser check passed
// (shared/browser-check.ts); otherwise the page's notice names what's missing.
import '../../../../shared/guard.ts';
import './page.css';
import {
  newFileId,
  parseProgress,
  partBlock,
  resultsPage,
  type PartHandle,
  type Progress,
} from 'editor-contracts';
import { holdResponder } from 'editor-contracts/bus';
import { StrictMode, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Controls, type PartControl } from './Controls.tsx';
import { watchBusDown } from './bus-down.ts';
import { watchDurability } from './durability.ts';
import { watchEngineDown } from './engine-down.ts';
import { watchEngineReady } from './engine-ready.ts';
import { createFiles, type Current } from './files.ts';
import generatorSrc from './generator.ts?isolate';
import { openFeed } from './compare-feed.ts';
import { createEditorKernel } from './kernel.ts';
import { startDevtools } from './devtools.ts';
import { webLocks } from './locks.ts';
import { OpenFiles } from './OpenFiles.tsx';
import { isStoredAt, opfsRoot, sweepLeftovers } from './storage.ts';
import type { MainThreadRemotes } from './main-thread.ts';
import { modesFrom, readFrom } from './mode.ts';
import { watchParts } from './part-status.ts';
import { startParts } from './parts.ts';
import { basesFrom, entriesOf, type RemoteName } from './remotes.ts';
import { publishAgain } from './publish-again.ts';
import { watchCrashCause } from './crash-cause.ts';
import { failureText, Shell, type Failures } from './Shell.tsx';
import '../../../../shared/booted.ts';

const entries = entriesOf(
  basesFrom({
    editor: import.meta.env.VITE_EDITOR_REMOTE,
    engine: import.meta.env.VITE_ENGINE_REMOTE,
  }),
);
const params = new URLSearchParams(location.search);
const modes = modesFrom(params);
// How the isolate editor reads `parse.stats` (decision 99); a main-thread editor reads with a watch.
const read = modes.editor === 'isolate' ? readFrom(params) : undefined;
const kernel = createEditorKernel(entries);
// The bar's Devtools switch, and the panel with `?devtools=1`, before the parts start.
startDevtools(kernel);
// Before anything else, so neither one-time event is missed.
const durability = watchDurability(kernel);
const busDown = watchBusDown(kernel);
// The open file and the query go out again after the bus restarts (isoloop/web#517): what
// publishes either in this page does it through here. Before the parts start.
const publish = publishAgain(kernel);
// Before the engine starts, so its first record is heard.
const engineReady = watchEngineReady(kernel);
// Says on `parse.progress` that the engine is down for good, since it can't (isoloop/web#526).
watchEngineDown(kernel, parseProgress);
// Before the parts are spawned, so no ready is missed: the controls wait for it.
const partStatus = watchParts(kernel);
// Before the parts are spawned too: says when the crash control caused a part's last crash.
const crashCause = watchCrashCause(kernel);
// One reader, for the crash control (decision 95). `@experimental`.
const inspector = kernel.inspect();
// Only in the comparison's own build (`--mode compare`, vite.config.ts): the published
// one drops this line, and scripts/check-builds.ts checks that it did.
if (import.meta.env.MODE === 'compare') openFeed(inspector);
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
        kernel: { ...kernel, publish },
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
  const states = useSyncExternalStore(
    (fn) => partStatus.subscribe(fn),
    () => partStatus.get(),
  );
  // A part back after the fallback's Retry no longer shows why it stopped.
  useEffect(
    () =>
      kernel.on('isolate:ready', ({ id }) =>
        setFailures((f) =>
          id in f ? Object.fromEntries(Object.entries(f).filter(([part]) => part !== id)) : f,
        ),
      ),
    [],
  );
  /** The main-thread parts once started, and whether the editor's crash control has thrown. */
  const [handles, setHandles] = useState<Partial<Record<RemoteName, PartHandle>>>({});
  const [editorCrashed, setEditorCrashed] = useState(false);
  const controls = useMemo(() => {
    const control = (part: RemoteName): PartControl => {
      const block = (): void => {
        // On the part's own thread, from its handler (decision 95).
        void kernel.publish(partBlock, { part }).catch((e: unknown) => console.error(e));
      };
      if (modes[part] === 'isolate')
        return {
          up: states[part].up,
          where: 'isolate',
          block,
          crash: () => {
            void crashCause
              .kill(part, () => inspector.kill(part))
              .catch((e: unknown) => console.error(e));
          },
        };
      const handle = handles[part];
      return {
        // The editor's boundary has caught its crash: a reload is the way back.
        up: handle !== undefined && !(part === 'editor' && editorCrashed),
        where: 'main',
        block,
        crash: () => {
          if (part === 'editor') setEditorCrashed(true);
          handle?.crash();
        },
      };
    };
    return { engine: control('engine'), editor: control('editor') };
  }, [states, handles, editorCrashed]);
  // Starts both parts once the surface is in the page; the cleanup stops them.
  // Each part keeps its own failure, so two failed parts both show.
  const onSurface = useCallback(
    (surface: HTMLElement) =>
      startParts(
        { ...kernel, publish },
        modes,
        surface,
        mainThread,
        (part: RemoteName, e: unknown) => {
          console.error(e);
          // After a good start, the fourth crash within the kernel's rule (decision 97).
          const message = failureText(
            part,
            partStatus.get()[part].started,
            crashCause.why(part, e),
          );
          setFailures((f) => ({ ...f, [part]: message }));
        },
        held,
        (part, handle) => setHandles((h) => ({ ...h, [part]: handle })),
        read,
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
      controls={<Controls parts={controls} />}
      restarts={modes.engine === 'isolate' ? states.engine.restarts : 0}
      openSize={current?.size}
      openId={current?.id}
      durability={durability}
      busDown={busDown}
      read={read}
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
