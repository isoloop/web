// Whether the engine can answer `file.keep` now (decision 84). Its responder
// reads from `latest`, like `kernel.respond` (decision 71; isoloop ADR 0030,
// decision 10), so a request sent before it subscribes, while the engine
// starts or restarts after a crash, never reaches it and waits out its
// timeout. The engine subscribes to everything, `file.keep` included, then
// publishes its start record on `parse.progress` (all zero), and an isolate
// sends its calls on one port in order: once that record is on the bus, the
// responder is listening.
import type { KernelEvents } from '@isoloop/host';
import { parseProgress, type Progress } from 'editor-contracts';
import type { KernelBus } from 'editor-contracts/bus';

/** What the readiness watch needs of the kernel. */
export type ReadyKernel = Pick<KernelBus, 'subscribe'> & {
  on<E extends 'isolate:ready' | 'isolate:crash' | 'isolate:failed'>(
    event: E,
    fn: (e: KernelEvents[E]) => void,
  ): () => void;
};

export interface EngineReady {
  /** Whether the engine is listening for requests now. */
  get(): boolean;
  /** Hears each change; returns the function that stops it. */
  subscribe(fn: () => void): () => void;
  /** Stops watching. */
  stop(): void;
}

/** The record the engine publishes once it has subscribed to its topics. */
const isStart = (p: Progress): boolean =>
  p.bytes === 0 && p.lines === 0 && p.ms === 0 && p.reparsedBytes === 0;

/**
 * Watches the engine's readiness: not ready until its first `parse.progress`
 * record, and not ready again from a crash until the restarted engine's start
 * record, counted only after its `isolate:ready`, so a record the old engine
 * sent before it died doesn't count.
 * @param engineId The engine isolate's id (src/parts.ts).
 */
export function watchEngineReady(kernel: ReadyKernel, engineId = 'engine'): EngineReady {
  /**
   * `starting`: the first start, where any record counts. `down`: crashed or
   * failed. `restarted`: loaded again after a crash; its start record counts.
   */
  let state: 'starting' | 'down' | 'restarted' | 'up' = 'starting';
  const listeners = new Set<() => void>();
  const set = (next: typeof state): void => {
    const was = state === 'up';
    state = next;
    if (was !== (state === 'up')) for (const fn of listeners) fn();
  };
  const down = (e: { id: string }): void => {
    if (e.id === engineId) set('down');
  };
  const offs = [
    kernel.subscribe(
      parseProgress,
      (r) => {
        if (state === 'starting' || (state === 'restarted' && isStart(r.value))) set('up');
      },
      { from: 'earliest' },
    ),
    kernel.on('isolate:ready', (e) => {
      if (e.id === engineId && state === 'down') set('restarted');
    }),
    kernel.on('isolate:crash', down),
    kernel.on('isolate:failed', down),
  ];
  return {
    get: () => state === 'up',
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    stop() {
      for (const off of offs) off();
      listeners.clear();
    },
  };
}
