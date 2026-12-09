// Starts each remote where its mode says (decisions 7 and 14): as an isolate
// in the remote's own pool, loaded through `mf:`, or on the main thread
// through Module Federation's runtime, with the kernel as its bus. Either way
// it returns the function that stops it, and a remote that can't start says
// why: on the main thread the load rejects; as an isolate the kernel retries
// it and then marks it `failed`, which reaches `onFailed`.
import type { IsolateManifest, KernelEvents } from '@isoloop/host';
import type { EditorBus } from 'editor-contracts/bus';
import { EDITOR_GRANTS, ENGINE_GRANTS } from 'editor-contracts/grants';
import type { MainThreadRemotes } from './main-thread.ts';
import { POOLS, type Mode, type Modes } from './mode.ts';
import type { RemoteName } from './remotes.ts';

export type Stop = () => void;

/** What the parts need of the kernel: spawning, its `failed` event, and the bus a main-thread part gets. */
export type PartsKernel = EditorBus & {
  spawn(manifest: IsolateManifest): { stop(): Promise<void> };
  on(event: 'isolate:failed', fn: (e: KernelEvents['isolate:failed']) => void): () => void;
};

/** Called when a part running as an isolate has `failed`: its last crash's message. */
export type OnFailed = (error: Error) => void;

/**
 * Spawns `manifest` and passes its `failed` event to `onFailed` until it's
 * stopped. The listener goes on before the spawn, so a failure the kernel
 * reports at once still arrives.
 */
function spawnPart(kernel: PartsKernel, manifest: IsolateManifest, onFailed: OnFailed): Stop {
  const off = kernel.on('isolate:failed', (e) => {
    if (e.id === manifest.id) onFailed(new Error(e.message));
  });
  try {
    const handle = kernel.spawn(manifest);
    return () => {
      off();
      void handle.stop();
    };
  } catch (e) {
    off();
    throw e;
  }
}

export async function startEngine(
  kernel: PartsKernel,
  mode: Mode,
  remotes: () => Promise<MainThreadRemotes>,
  onFailed: OnFailed,
): Promise<Stop> {
  if (mode === 'isolate')
    return spawnPart(
      kernel,
      { id: 'engine', src: 'mf:engine/Engine.isolate', grants: ENGINE_GRANTS, pool: POOLS.engine },
      onFailed,
    );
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
  onFailed: OnFailed,
): Promise<Stop> {
  if (mode === 'isolate')
    return spawnPart(
      kernel,
      {
        id: 'editor',
        src: 'mf:editor/Editor.isolate',
        surface,
        grants: EDITOR_GRANTS,
        pool: POOLS.editor,
      },
      onFailed,
    );
  const { mountEditor } = await (
    await remotes()
  ).load<{
    mountEditor: (el: Element, bus: EditorBus) => Stop;
  }>('editor', 'Editor');
  return mountEditor(surface, kernel);
}

/**
 * Starts both parts, each where `modes` says, and returns the function that
 * stops them, including a part still loading on the main thread, which is
 * stopped once it has loaded. `onFail` hears why a part didn't start, until
 * the parts are stopped.
 */
export function startParts(
  kernel: PartsKernel,
  modes: Modes,
  surface: Element,
  remotes: () => Promise<MainThreadRemotes>,
  onFail: (part: RemoteName, error: unknown) => void,
): Stop {
  let stopped = false;
  const fail =
    (part: RemoteName) =>
    (e: unknown): undefined => {
      if (!stopped) onFail(part, e);
      return undefined;
    };
  const parts = [
    startEngine(kernel, modes.engine, remotes, fail('engine')).catch(fail('engine')),
    startEditor(kernel, modes.editor, surface, remotes, fail('editor')).catch(fail('editor')),
  ];
  return () => {
    stopped = true;
    for (const part of parts) void part.then((stop) => stop?.());
  };
}
