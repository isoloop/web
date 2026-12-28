// The page of the two native builds (decisions 8 and 68): the same shell, file
// controls and editor as the Isoloop build, with no kernel, no bus and no
// watchers. The editor and the engine call each other through the page's
// store (src/native/store.ts); the editor remote mounts on it with
// `mountNativeEditor`. Files open straight to the engine, with the same locks
// as the Isoloop build, which shares this origin's OPFS (src/open-file.ts).
import { newFileId, type PartHandle } from 'editor-contracts/values';
import type { EditorSource } from 'editor-contracts/editor-source';
import { StrictMode, useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { Controls } from '../Controls.tsx';
import { createRoot } from 'react-dom/client';
import type { MainThreadRemotes } from '../main-thread.ts';
import { webLocks } from '../locks.ts';
import { createNativeFiles, type Current } from '../open-file.ts';
import { OpenFiles } from '../OpenFiles.tsx';
import type { RemoteName } from '../remotes.ts';
import { failureText, Shell, type Failures } from '../Shell.tsx';
import { isStoredAt, opfsRoot, sweepLeftovers } from '../storage.ts';
import type { NativeEngine } from './engine.ts';
import { createParseStore, type ParseStore } from './store.ts';

export interface NativeOptions {
  build: 'native' | 'native-workers';
  /** Module Federation's runtime on the main thread, which loads `./Editor` (and `./Engine` in plain native). */
  mainThread: () => Promise<MainThreadRemotes>;
  /** Starts the engine, feeding `store`. */
  engine: (store: ParseStore) => NativeEngine;
}

type Mount = (el: Element, source: EditorSource) => PartHandle;

/** Renders the native page into `#root`. */
export async function startNative({ build, mainThread, engine: start }: NativeOptions) {
  const locks = webLocks();
  // OPFS, where the page has it (decision 28). Output and part-written files
  // left by tabs that have closed or crashed go at once (decision 77).
  const opfs = await opfsRoot();
  if (opfs)
    void sweepLeftovers(opfs, locks).catch((e: unknown) =>
      console.warn('Files left by closed tabs were not removed:', e),
    );

  /** Why each part failed, heard before the page renders too. */
  let failures: Failures = {};
  const failureListeners = new Set<() => void>();
  /** Whether each part ever started: one that did "stopped" when it's down for good. */
  const started = (part: RemoteName): boolean =>
    part === 'engine' ? store.progress.get() !== undefined : false;
  const fail = (part: RemoteName, e: unknown): void => {
    console.error(e);
    failures = { ...failures, [part]: failureText(part, started(part), e) };
    for (const fn of failureListeners) fn();
  };

  const store = createParseStore((why) => fail('engine', new Error(why)));
  const engine = start(store);
  const source: EditorSource = {
    progress: store.progress,
    stats: store.stats,
    errors: store.errors,
    page: (ask) => engine.page(ask),
    query: async ({ planId, ...plan }) => engine.query(plan, planId),
  };
  const useProgress = () =>
    useSyncExternalStore(
      (fn) => store.progress.subscribe(fn),
      () => store.progress.get(),
    );

  function App() {
    const [current, setCurrent] = useState<Current>();
    const engineStatus = useSyncExternalStore(
      (fn) => engine.status.subscribe(fn),
      () => engine.status.get(),
    );
    /** The editor once mounted, and whether its crash control has thrown. */
    const [editor, setEditor] = useState<PartHandle>();
    const [editorCrashed, setEditorCrashed] = useState(false);
    const shown = useSyncExternalStore(
      (fn) => {
        failureListeners.add(fn);
        return () => failureListeners.delete(fn);
      },
      () => failures,
    );
    const files = useMemo(
      () =>
        createNativeFiles({
          locks,
          newId: newFileId,
          open: (file) => engine.open(file),
          onOpen: setCurrent,
          ...(opfs && { isStored: (path: string) => isStoredAt(opfs, path) }),
        }),
      [],
    );
    // Mounts the editor on the main thread once the surface is in the page;
    // a stop before it has loaded means it never mounts.
    const onSurface = useCallback((surface: HTMLElement) => {
      let stopped = false;
      let mounted: PartHandle | undefined;
      void mainThread()
        .then((remotes) => remotes.load<{ mountNativeEditor: Mount }>('editor', 'Editor'))
        .then(({ mountNativeEditor }) => {
          if (stopped) return;
          mounted = mountNativeEditor(surface, source);
          setEditor(mounted);
        })
        .catch((e: unknown) => {
          if (!stopped) fail('editor', e);
        });
      return () => {
        stopped = true;
        mounted?.stop();
      };
    }, []);
    const engineWhere = build === 'native' ? 'main' : 'worker';
    const controls = {
      engine: {
        up: engineStatus?.up ?? false,
        where: engineWhere,
        block: () => engine.block(),
        crash: () => engine.crash(),
      },
      editor: {
        // The boundary has caught its crash: a reload is the way back.
        up: editor !== undefined && !editorCrashed,
        where: 'main',
        block: () => editor?.block(),
        crash: () => {
          setEditorCrashed(true);
          editor?.crash();
        },
      },
    } as const;
    return (
      <Shell
        build={build}
        where={{ editor: 'main', engine: engineWhere }}
        useProgress={useProgress}
        onSurface={onSurface}
        failures={shown}
        controls={<Controls parts={controls} />}
        restarts={engineStatus?.restarts ?? 0}
        openSize={current?.size}
        openId={current?.id}
        files={
          <OpenFiles
            files={files}
            root={opfs}
            locks={locks}
            current={current}
            canKeep={false}
            canGenerate={false}
            engineReady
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
}
