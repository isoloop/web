import type { KernelEvents } from '@isoloop/host';
import { describe, expect, it, vi } from 'vitest';
import { watchParts, type StatusKernel } from './part-status.ts';

type Ev = 'isolate:ready' | 'isolate:crash' | 'isolate:failed';

/** A kernel whose events the test sends. */
function eventKernel() {
  const on = new Map<Ev, Set<(...args: never[]) => void>>();
  const kernel: StatusKernel = {
    on(event, fn) {
      const set = on.get(event) ?? new Set();
      on.set(event, set);
      set.add(fn);
      return () => set.delete(fn);
    },
  };
  const emit = <E extends Ev>(event: E, e: KernelEvents[E]): void => {
    for (const fn of on.get(event) ?? []) Reflect.apply(fn, undefined, [e]);
  };
  return { kernel, emit };
}

const crash = { reason: 'worker_error' as const, message: 'killed' };

describe('the parts’ status for the controls (Isoloop build)', () => {
  it('is up from ready to crash, and counts the readies after the first as restarts', () => {
    const { kernel, emit } = eventKernel();
    const status = watchParts(kernel);
    const heard = vi.fn();
    status.subscribe(heard);
    expect(status.get().engine).toEqual({ up: false, started: false, restarts: 0 });
    emit('isolate:ready', { id: 'engine' });
    expect(status.get().engine).toEqual({ up: true, started: true, restarts: 0 });
    emit('isolate:crash', { id: 'engine', ...crash });
    expect(status.get().engine).toEqual({ up: false, started: true, restarts: 0 });
    emit('isolate:ready', { id: 'engine' });
    expect(status.get().engine).toEqual({ up: true, started: true, restarts: 1 });
    emit('isolate:failed', { id: 'engine', ...crash });
    expect(status.get().engine.up).toBe(false);
    // The editor is apart; other isolates are ignored.
    expect(status.get().editor).toEqual({ up: false, started: false, restarts: 0 });
    emit('isolate:ready', { id: 'generator' });
    expect(heard).toHaveBeenCalledTimes(4);
    status.stop();
    emit('isolate:ready', { id: 'editor' });
    expect(status.get().editor.up).toBe(false);
  });
});
