// Starts each remote where its mode says (decisions 7 and 14): as an isolate
// in the remote's own pool, loaded through `mf:`, or on the main thread
// through Module Federation's runtime, with the kernel as its bus. A remote
// that can't start says why: on the main thread the load rejects; as an
// isolate the kernel retries it and then marks it `failed`.
import type { IsolateManifest, KernelEvents } from '@isoloop/host';
import {
  fromKernel,
  type EditorBus,
  type HeldResponder,
  type KernelBus,
} from 'editor-contracts/bus';
import { EDITOR_GRANTS, ENGINE_GRANTS } from 'editor-contracts/grants';
import type { EditorConfig, PartHandle, StatsReader } from 'editor-contracts/values';
import type { MainThreadRemotes } from './main-thread.ts';
import { POOLS, type Modes } from './mode.ts';
import { PARTS, type RemoteName } from './remotes.ts';
import { startWriter } from './writer.ts';

export type Stop = () => void;

/**
 * What the parts need of the kernel: spawning, its `failed` event, and the
 * bus calls a main-thread part gets, through `fromKernel`.
 */
export type PartsKernel = Omit<KernelBus, 'on'> & {
  spawn(manifest: IsolateManifest): { stop(): Promise<void> };
  on<E extends 'isolate:failed' | 'bus:crash'>(
    event: E,
    fn: (e: KernelEvents[E]) => void,
  ): () => void;
};

export { PARTS } from './remotes.ts';

/**
 * A part as an isolate: its `mf:` src, its grants and its pool; the editor
 * renders into `surface`, and its `config` says how it reads `parse.stats`.
 * A restart reuses the manifest, so a restarted editor reads the same way.
 */
export function manifestOf(
  part: RemoteName,
  surface: Element,
  read: StatsReader = 'watch',
): IsolateManifest {
  const config: EditorConfig = { read };
  return part === 'engine'
    ? { id: 'engine', src: 'mf:engine/Engine.isolate', grants: ENGINE_GRANTS, pool: POOLS.engine }
    : {
        id: 'editor',
        src: 'mf:editor/Editor.isolate',
        surface,
        config,
        grants: EDITOR_GRANTS,
        pool: POOLS.editor,
      };
}

/** A main-thread part, loaded and ready to run: it starts on `bus` (the editor into `surface`). */
type Mount = (surface: Element, bus: EditorBus) => PartHandle;

/** Loads a part's `./Engine` or `./Editor` on the main thread, without starting it. */
async function loadOnMain(
  part: RemoteName,
  remotes: () => Promise<MainThreadRemotes>,
): Promise<Mount> {
  const loaded = await remotes();
  if (part === 'engine') {
    const { startEngine } = await loaded.load<{
      startEngine: (bus: EditorBus, options: { writer: () => Worker }) => PartHandle;
    }>('engine', 'Engine');
    // Its output goes through the writer worker (decision 80).
    return (_surface, bus) => startEngine(bus, { writer: startWriter });
  }
  const { mountEditor } = await loaded.load<{ mountEditor: Mount }>('editor', 'Editor');
  return mountEditor;
}

/**
 * Starts both parts, each where `modes` says, and returns the function that
 * stops them. Isolates are spawned before it returns, so a stop and a new
 * start right after (an unmount and a remount) never find the ids taken. A
 * main-thread part that loads after the stop is never started. `onFail`
 * hears why a part didn't start, until the parts are stopped. Stopping twice
 * does nothing more.
 *
 * `held` are the host responders the shell registered for a main-thread
 * engine before anything started (decisions 70 and 71): the engine's
 * `respond` attaches to them, and if it doesn't load, their waiting requests
 * settle at once (ADR 0030, decision 6); the callers still time out.
 *
 * `onMount` gets each main-thread part's handle once it has started, for
 * the crash control (decision 93); it hears nothing after the stop.
 *
 * `read` is how an isolate editor reads `parse.stats` (`?read=`, decision 99).
 */
export function startParts(
  kernel: PartsKernel,
  modes: Modes,
  surface: Element,
  remotes: () => Promise<MainThreadRemotes>,
  onFail: (part: RemoteName, error: unknown) => void,
  held: readonly HeldResponder[] = [],
  onMount: (part: RemoteName, handle: PartHandle) => void = () => {},
  read: StatsReader = 'watch',
): Stop {
  let stopped = false;
  const stops: Stop[] = [];
  const bus = fromKernel(kernel, held);
  for (const part of PARTS) {
    const fail = (e: unknown): void => {
      if (!stopped) onFail(part, e);
    };
    if (modes[part] === 'isolate') {
      // The listener goes on before the spawn, so a failure the kernel
      // reports at once still arrives.
      const off = kernel.on('isolate:failed', (e) => {
        if (e.id === part) fail(new Error(e.message));
      });
      try {
        const handle = kernel.spawn(manifestOf(part, surface, read));
        stops.push(() => {
          off();
          void handle.stop();
        });
      } catch (e) {
        off();
        fail(e);
      }
    } else {
      void loadOnMain(part, remotes)
        .then((mount) => {
          if (stopped) return;
          const handle = mount(surface, bus);
          stops.push(() => handle.stop());
          onMount(part, handle);
        })
        .catch((e: unknown) => {
          if (part === 'engine') for (const h of held) h.fail(e);
          fail(e);
        });
    }
  }
  return () => {
    if (stopped) return;
    stopped = true;
    for (const stop of stops.splice(0)) stop();
  };
}
