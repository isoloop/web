import type { BusClient } from '@isoloop/runtime';
import { describe, expect, it } from 'vitest';
import type { Source, StreamName, Streams } from '../core/streams';
import { busSource, MAX_IN_FLIGHT } from './source';

/** Publishes `i` as the record: the fake bus only records what it was sent. */
const pub = (src: Source, stream: StreamName, i: number): void => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake bus never reads the record
  src.publish(stream, i as unknown as Streams[typeof stream]);
};

/** A macrotask: every settled publish's continuations have run by then. */
const flush = (): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, 0);
  });

/** A bus client whose publishes wait until `answer` settles them, and that rejects past 1,000 waiting, as the real one does. */
function fakeBus() {
  const sent: number[] = [];
  const open: { settle: () => void; fail: (e: unknown) => void }[] = [];
  let rejected = 0;
  const publish = (_topic: unknown, value: unknown): Promise<unknown> => {
    if (open.length >= 1000) {
      rejected++;
      return Promise.reject(new Error('bus_unavailable'));
    }
    sent.push(Number(value));
    return new Promise((settle, fail) => {
      open.push({ settle: () => settle({ offset: 0 }), fail });
    });
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the source only calls publish
  const bus = { publish } as unknown as BusClient;
  const answer = async (n: number, fail = false): Promise<void> => {
    for (const p of open.splice(0, n)) {
      if (fail) p.fail(new Error('invalid'));
      else p.settle();
    }
    await flush();
  };
  /** Answers 100 at a time until nothing waits. */
  const drain = async (): Promise<void> => {
    if (open.length === 0) return;
    await answer(100);
    await drain();
  };
  return {
    bus,
    drain,
    sent,
    answer,
    open: () => open.length,
    rejected: () => rejected,
  };
}

describe('busSource publish (web#366)', () => {
  it('keeps a burst past the bus client limit, in order, instead of losing it', async () => {
    const b = fakeBus();
    const src = busSource(b.bus);
    // A replay catching up after a block: 1,200 overdue ticks in one turn.
    for (let i = 0; i < 1200; i++) pub(src, 'trades', i);
    expect(b.open()).toBe(MAX_IN_FLIGHT);
    await b.drain();
    expect(b.rejected()).toBe(0);
    expect(b.sent).toEqual(Array.from({ length: 1200 }, (_, i) => i));
  });

  it('shares the limit across sources over the same client', async () => {
    const b = fakeBus();
    const one = busSource(b.bus);
    const two = busSource(b.bus);
    for (let i = 0; i < 400; i++) pub(one, 'trades', i);
    for (let i = 400; i < 800; i++) pub(two, 'book', i);
    expect(b.open()).toBe(MAX_IN_FLIGHT);
    await b.drain();
    expect(b.sent).toHaveLength(800);
  });

  it('moves on past a publish the bus rejects', async () => {
    const b = fakeBus();
    const src = busSource(b.bus);
    for (let i = 0; i < MAX_IN_FLIGHT + 1; i++) pub(src, 'trades', i);
    await b.answer(1, true);
    expect(b.open()).toBe(MAX_IN_FLIGHT);
    expect(b.sent).toHaveLength(MAX_IN_FLIGHT + 1);
  });
});
