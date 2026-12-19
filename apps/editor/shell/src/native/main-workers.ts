// The native + worker build's entry (decision 8): the editor on the main
// thread through Module Federation's runtime, and the engine in a
// hand-written worker of the page's own, with no kernel; they talk over
// `postMessage` (decision 68). The engine writes its output to OPFS itself,
// as a worker can.
import '../../../../../shared/guard.ts';
import '../page.css';
import { mainThreadRemotes } from '../main-thread.ts';
import { entriesFromEnv } from '../remotes.ts';
import { workerEngine } from './engine.ts';
import { THREADS } from '../threads.ts';
import { startNative } from './page.tsx';
import '../../../../../shared/booted.ts';

const remotes = mainThreadRemotes(entriesFromEnv());

/** Vite bundles a worker only from `new Worker(new URL(...))` written out in full. */
const startEngineWorker = (): Worker =>
  new Worker(new URL('../engine.worker.ts', import.meta.url), {
    type: 'module',
    name: THREADS['native-workers'].workers.engine,
  });

await startNative({
  build: 'native-workers',
  mainThread: async () => remotes,
  engine: (store) => workerEngine(startEngineWorker, store),
});
