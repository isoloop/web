// The engine's own worker in the native + worker build (decision 8): a
// hand-written worker, with no Isoloop, that runs the engine remote's parse
// loop and talks to the page over `postMessage` (decision 68). Its code is
// the engine remote's `serveEngine` (src/worker-remote.ts, src/worker-boot.ts);
// it has sync access handles, so the engine writes its output to OPFS itself.
import { bootEngine } from './worker-boot.ts';
import { engineInWorker } from './worker-remote.ts';

const take = bootEngine(engineInWorker('engine-worker'), (message) => self.postMessage(message));
self.addEventListener('message', (e: MessageEvent<unknown>) => take(e.data));
