// The writer worker (decision 80): the main-thread engine's output goes
// through it to OPFS, since only a worker has a sync access handle. Served
// from the shell's origin, as a worker script must be; its code is the engine
// remote's `serveWriter`, loaded from `./Engine` with Module Federation's
// runtime (src/writer-boot.ts).
import { createInstance } from '@module-federation/runtime';
import { basesFrom, entriesOf } from './remotes.ts';
import { bootWriter } from './writer-boot.ts';

const { engine } = entriesOf(
  basesFrom({
    editor: import.meta.env.VITE_EDITOR_REMOTE,
    engine: import.meta.env.VITE_ENGINE_REMOTE,
  }),
);
const mf = createInstance({
  name: 'writer',
  remotes: [{ name: 'engine', entry: engine, type: 'module' }],
  // The entry as an ES module, as `@isoloop/federation`'s loader takes it in
  // an isolate: in a worker the runtime would otherwise take its Node.js
  // path, which builds the entry from a string, and the CSP refuses that.
  plugins: [
    {
      name: 'writer-esm-entry',
      loadEntry: ({ remoteInfo }) => import(/* @vite-ignore */ remoteInfo.entry),
    },
  ],
});
const take = bootWriter(
  () => mf.loadRemote('engine/Engine'),
  (message) => self.postMessage(message),
);
self.addEventListener('message', (e: MessageEvent<unknown>) => take(e.data));
