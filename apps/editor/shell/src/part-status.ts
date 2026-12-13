// Each isolate part's state for the block and crash controls, in the Isoloop
// build (decisions 12 and 95). `kernel.inspect().kill(id)` does nothing
// before the isolate has loaded, so a part is up from its `isolate:ready`
// and down from its `isolate:crash` or `isolate:failed` until the next
// ready. A part that was ever ready "stopped" when it fails for good; one
// that never was "didn't start". The engine's restarts are its readies after
// the first. Made with the kernel, before any part is spawned, so no event
// is missed.
import type { KernelEvents } from '@isoloop/host';
import { PARTS, type RemoteName } from './remotes.ts';

/** What the status watch needs of the kernel. */
export type StatusKernel = {
  on<E extends 'isolate:ready' | 'isolate:crash' | 'isolate:failed'>(
    event: E,
    fn: (e: KernelEvents[E]) => void,
  ): () => void;
};

export interface PartState {
  /** Ready, and not crashed since. */
  up: boolean;
  /** Was ready at least once. */
  started: boolean;
  /** Readies after the first: restarts after a crash. */
  restarts: number;
}

export type PartStates = Readonly<Record<RemoteName, PartState>>;

export interface PartStatus {
  get(): PartStates;
  /** Hears each change; returns the function that stops it. */
  subscribe(fn: () => void): () => void;
  stop(): void;
}

const DOWN: PartState = { up: false, started: false, restarts: 0 };

export function watchParts(kernel: StatusKernel): PartStatus {
  let states: PartStates = { engine: DOWN, editor: DOWN };
  const listeners = new Set<() => void>();
  const isPart = (id: string): id is RemoteName => (PARTS as readonly string[]).includes(id);
  const update = (id: string, next: (s: PartState) => PartState): void => {
    if (!isPart(id)) return;
    states = { ...states, [id]: next(states[id]) };
    for (const fn of listeners) fn();
  };
  const down = ({ id }: { id: string }): void => update(id, (s) => ({ ...s, up: false }));
  const offs = [
    kernel.on('isolate:ready', ({ id }) =>
      update(id, (s) => ({
        up: true,
        started: true,
        restarts: s.started ? s.restarts + 1 : 0,
      })),
    ),
    kernel.on('isolate:crash', down),
    kernel.on('isolate:failed', down),
  ];
  return {
    get: () => states,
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
