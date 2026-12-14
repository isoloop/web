// Starts the writer worker the main-thread engine writes its output through
// (decision 80). Vite bundles a worker only from `new Worker(new URL(...))`
// written out in full, as the dashboards do.
export const startWriter = (): Worker =>
  new Worker(new URL('./writer.worker.ts', import.meta.url), {
    type: 'module',
    name: 'engine-writer',
  });
