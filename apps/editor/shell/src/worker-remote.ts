// The engine remote's `./Engine` in a worker of the shell's own, loaded with
// Module Federation's runtime: the writer worker (decision 80) and the native
// + worker build's engine worker (decision 8). Each worker's script is served
// from the shell's origin, as a worker script must be, and loads its code
// from the engine remote, so the code stays the engine's.
import { createInstance } from '@module-federation/runtime';
import { basesFrom, entriesOf } from './remotes.ts';

/**
 * A loader for the engine remote's `./Engine` in this worker.
 * @param name The federation instance's name.
 */
export function engineInWorker(name: string): () => Promise<unknown> {
  const { engine } = entriesOf(
    basesFrom({
      editor: import.meta.env.VITE_EDITOR_REMOTE,
      engine: import.meta.env.VITE_ENGINE_REMOTE,
    }),
  );
  const mf = createInstance({
    name,
    remotes: [{ name: 'engine', entry: engine, type: 'module' }],
    // The entry as an ES module, as `@isoloop/federation`'s loader takes it in
    // an isolate: in a worker the runtime would otherwise take its Node.js
    // path, which builds the entry from a string, and the CSP refuses that.
    plugins: [
      {
        name: `${name}-esm-entry`,
        loadEntry: ({ remoteInfo }) => import(/* @vite-ignore */ remoteInfo.entry),
      },
    ],
  });
  return () => mf.loadRemote('engine/Engine');
}
