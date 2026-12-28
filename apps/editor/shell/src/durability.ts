// Why the bus keeps its persistent topics in memory, from the kernel's
// `bus:durability_degraded`, which fires once. Listened to from the task the
// kernel is made in, before the bus can start, so the page never misses it,
// however late it renders.
import type { KernelEvents } from '@isoloop/host';

export type Degraded = KernelEvents['bus:durability_degraded']['reason'];

/** The reason, once it's known, as React's `useSyncExternalStore` reads it. */
export interface Durability {
  get(): Degraded | undefined;
  subscribe(fn: () => void): () => void;
}

/** Starts listening on `kernel` at once. */
export function watchDurability(kernel: {
  on(
    event: 'bus:durability_degraded',
    fn: (e: KernelEvents['bus:durability_degraded']) => void,
  ): () => void;
}): Durability {
  let reason: Degraded | undefined;
  const listeners = new Set<() => void>();
  kernel.on('bus:durability_degraded', (e) => {
    reason = e.reason;
    for (const fn of listeners) fn();
  });
  return {
    get: () => reason,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
