// Starts the writer worker the main-thread engine writes its output through
// (decision 80). Vite bundles a worker only from `new Worker(new URL(...))`
// written out in full, as the dashboards do; its options may name the worker
// from a constant, as long as `type` is written out.
import { THREADS } from './threads.ts';

export const startWriter = (): Worker =>
  new Worker(new URL('./writer.worker.ts', import.meta.url), {
    type: 'module',
    name: THREADS.native.workers.writer,
  });
