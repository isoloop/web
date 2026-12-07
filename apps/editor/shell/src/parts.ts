// Starts each remote where its mode says (decisions 7 and 14): as an isolate
// in the remote's own pool, loaded through `mf:`, or on the main thread
// through Module Federation's runtime, with the kernel as its bus. Either way
// it returns the function that stops it.
import type { IsolateManifest } from '@isoloop/host';
import type { EditorBus } from 'editor-contracts/bus';
import { EDITOR_GRANTS, ENGINE_GRANTS } from 'editor-contracts/grants';
import type { MainThreadRemotes } from './main-thread.ts';
import { POOLS, type Mode } from './mode.ts';

type Stop = () => void;

/** What the parts need of the kernel: spawning, and the bus a main-thread part gets. */
export type PartsKernel = EditorBus & {
  spawn(manifest: IsolateManifest): { stop(): Promise<void> };
};

export async function startEngine(
  kernel: PartsKernel,
  mode: Mode,
  remotes: () => Promise<MainThreadRemotes>,
): Promise<Stop> {
  if (mode === 'isolate') {
    const handle = kernel.spawn({
      id: 'engine',
      src: 'mf:engine/Engine.isolate',
      grants: ENGINE_GRANTS,
      pool: POOLS.engine,
    });
    return () => void handle.stop();
  }
  const { startEngine: start } = await (
    await remotes()
  ).load<{ startEngine: (bus: EditorBus) => Stop }>('engine', 'Engine');
  return start(kernel);
}

export async function startEditor(
  kernel: PartsKernel,
  mode: Mode,
  surface: Element,
  remotes: () => Promise<MainThreadRemotes>,
): Promise<Stop> {
  if (mode === 'isolate') {
    const handle = kernel.spawn({
      id: 'editor',
      src: 'mf:editor/Editor.isolate',
      surface,
      grants: EDITOR_GRANTS,
      pool: POOLS.editor,
    });
    return () => void handle.stop();
  }
  const { mountEditor } = await (
    await remotes()
  ).load<{
    mountEditor: (el: Element, bus: EditorBus) => Stop;
  }>('editor', 'Editor');
  return mountEditor(surface, kernel);
}
