// A native entry with no Isoloop import of its own, whose worker has one.
export const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
