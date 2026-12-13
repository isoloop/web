// The writer worker (decision 80): the main-thread engine's output goes
// through it to OPFS, since only a worker has a sync access handle. Its code
// is the engine remote's `serveWriter` (src/worker-remote.ts,
// src/worker-boot.ts).
import { bootWriter } from './worker-boot.ts';
import { engineInWorker } from './worker-remote.ts';

const take = bootWriter(engineInWorker('writer'), (message) => self.postMessage(message));
self.addEventListener('message', (e: MessageEvent<unknown>) => take(e.data));
