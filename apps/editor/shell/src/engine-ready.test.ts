import { describe, expect, it } from 'vitest';
import { watchEngineReady, type ReadyKernel } from './engine-ready.ts';

type Event = 'isolate:ready' | 'isolate:crash' | 'isolate:failed' | 'bus:crash';

/** A kernel whose `parse.progress` records and isolate events the test sends. */
function fakeKernel() {
  const progress = new Set<(r: { value: never }) => void>();
  const listeners = new Map<Event, Set<(e: { id: string }) => void>>();
  const from: unknown[] = [];
  const kernel = {
    subscribe(_topic: unknown, fn: (r: { value: never }) => void, opts?: { from?: unknown }) {
      from.push(opts?.from);
      progress.add(fn);
      return () => progress.delete(fn);
    },
    on(event: Event, fn: (e: { id: string }) => void) {
      const set = listeners.get(event) ?? new Set();
      set.add(fn);
      listeners.set(event, set);
      return () => set.delete(fn);
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake has the calls the watch makes
    kernel: kernel as unknown as ReadyKernel,
    from,
    progress(bytes: number) {
      const value = { bytes, lines: bytes, ms: bytes, reparsedBytes: 0 };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- delivered as the bus would
      for (const fn of progress) fn({ value: value as never });
    },
    emit(event: Event, id = '') {
      for (const fn of listeners.get(event) ?? []) fn({ id });
    },
    listening: () => progress.size + [...listeners.values()].reduce((n, set) => n + set.size, 0),
  };
}

describe('watchEngineReady', () => {
  it('is ready once the engine’s first record is on the bus, read from the earliest', () => {
    const k = fakeKernel();
    const ready = watchEngineReady(k.kernel);
    expect(k.from).toEqual(['earliest']);
    expect(ready.get()).toBe(false);
    k.emit('isolate:ready', 'engine');
    expect(ready.get()).toBe(false);
    k.progress(0);
    expect(ready.get()).toBe(true);
  });

  it('is not ready from a crash until the restarted engine’s start record', () => {
    const k = fakeKernel();
    const ready = watchEngineReady(k.kernel);
    const changes: boolean[] = [];
    ready.subscribe(() => changes.push(ready.get()));
    k.progress(0);
    k.emit('isolate:crash', 'engine');
    expect(ready.get()).toBe(false);
    // A record the old engine sent before it died, delivered late.
    k.progress(5);
    k.progress(0);
    expect(ready.get()).toBe(false);
    k.emit('isolate:ready', 'engine');
    // Still the old engine's: not a start record.
    k.progress(7);
    expect(ready.get()).toBe(false);
    k.progress(0);
    expect(ready.get()).toBe(true);
    expect(changes).toEqual([true, false, true]);
  });

  it('takes any record of a restarted engine once the bus lost its start record (isoloop/web#517)', () => {
    const k = fakeKernel();
    const ready = watchEngineReady(k.kernel);
    k.progress(0);
    k.emit('isolate:crash', 'engine');
    k.emit('isolate:ready', 'engine');
    k.emit('bus:crash');
    expect(ready.get()).toBe(false);
    // The engine publishes its last record again, not its start.
    k.progress(7);
    expect(ready.get()).toBe(true);
    // The next crash starts over: a late record of that engine doesn't count.
    k.emit('isolate:crash', 'engine');
    k.emit('isolate:ready', 'engine');
    k.progress(8);
    expect(ready.get()).toBe(false);
    k.progress(0);
    expect(ready.get()).toBe(true);
  });

  it('is not ready once the engine failed, and ignores other isolates', () => {
    const k = fakeKernel();
    const ready = watchEngineReady(k.kernel);
    k.progress(3);
    k.emit('isolate:crash', 'generator-1');
    k.emit('isolate:failed', 'generator-1');
    expect(ready.get()).toBe(true);
    k.emit('isolate:failed', 'engine');
    expect(ready.get()).toBe(false);
    k.progress(0);
    expect(ready.get()).toBe(false);
  });

  it('stops listening when stopped', () => {
    const k = fakeKernel();
    const ready = watchEngineReady(k.kernel);
    expect(k.listening()).toBe(5);
    ready.stop();
    expect(k.listening()).toBe(0);
  });
});
