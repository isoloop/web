// Whether the bus is down for good, from the kernel's `bus:failed`, which
// fires once: after its fourth crash in a row the kernel starts no new one,
// and only a reload brings the bus back (isoloop/web#547). Only a bus that
// crashed counts (`reason`). One whose contracts couldn't be used (`code`)
// fails every isolate too, and the status bar shows those failures. Listened
// to from the task the kernel is made in, as src/durability.ts does, so the
// page never misses it.
import type { KernelEvents } from '@isoloop/host';

/** Whether the bus is down for good, as React's `useSyncExternalStore` reads it. */
export interface BusDown {
  get(): boolean;
  subscribe(fn: () => void): () => void;
}

/** Starts listening on `kernel` at once. */
export function watchBusDown(kernel: {
  on(event: 'bus:failed', fn: (e: KernelEvents['bus:failed']) => void): () => void;
}): BusDown {
  let down = false;
  const listeners = new Set<() => void>();
  kernel.on('bus:failed', (e) => {
    if (e.reason === undefined || down) return;
    down = true;
    for (const fn of listeners) fn();
  });
  return {
    get: () => down,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
