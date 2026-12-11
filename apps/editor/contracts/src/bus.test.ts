import type { ReplyOutputOf } from '@isoloop/bus';
import type { TypedRecord } from '@isoloop/protocol';
import { describe, expect, it, vi } from 'vitest';
import { fromIsolateBus, fromKernel, type IsolateBus, type RespondInfo } from './bus.ts';
import { resultsPage } from './contracts.ts';

type Handler = (r: TypedRecord<unknown>) => void | Promise<void>;

/** A `ctx.bus` that records subscriptions and replies. */
function fakeIsolateBus() {
  const handlers = new Map<string, { fn: Handler; from: unknown }>();
  const replies: { id: string | undefined; value: unknown }[] = [];
  let unsubscribed = 0;
  const bus: IsolateBus = {
    publish: async () => {},
    request: () => Promise.reject(new Error('the fake answers no request')),
    watch: () => () => {},
    subscribe: (topic, fn, opts) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake delivers whatever a test hands it
      handlers.set(topic.name, { fn: fn as Handler, from: opts?.from });
      return () => {
        unsubscribed += 1;
      };
    },
    reply: async (record, value) => {
      replies.push({ id: record.req?.id, value });
    },
  };
  const deliver = (topic: string, record: Partial<TypedRecord<unknown>>) =>
    handlers.get(topic)?.fn({ offset: 0, ts: 0, producer: 'editor', value: undefined, ...record });
  return {
    bus,
    handlers,
    replies,
    deliver,
    get unsubscribed() {
      return unsubscribed;
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
type Reply = ReplyOutputOf<typeof resultsPage>;
const page = (from: number): Reply => ({ of: 'input', from, lines: [], cut: [], total: 0 });

describe('fromIsolateBus', () => {
  it('answers each request with what the handler returns, from latest', async () => {
    const fake = fakeIsolateBus();
    const seen: [unknown, Omit<RespondInfo, 'signal'>][] = [];
    const off = fromIsolateBus(fake.bus, new AbortController().signal).respond(
      resultsPage,
      async (value, { id, from, key }) => {
        seen.push([value, { id, from, ...(key === undefined ? {} : { key }) }]);
        return page(value.from);
      },
    );
    expect(fake.handlers.get(resultsPage.name)?.from).toBeUndefined();
    const ask = { of: 'input', from: 3, count: 10 };
    await fake.deliver(resultsPage.name, {
      value: ask,
      key: 'k',
      req: { from: 'editor', id: 'r1' },
    });
    await settle();
    expect(seen).toEqual([[ask, { id: 'r1', from: 'editor', key: 'k' }]]);
    expect(fake.replies).toEqual([{ id: 'r1', value: page(3) }]);
    off();
    expect(fake.unsubscribed).toBe(1);
  });

  it('ignores a record that asks nothing', async () => {
    const fake = fakeIsolateBus();
    const handler = vi.fn(() => page(0));
    fromIsolateBus(fake.bus, new AbortController().signal).respond(resultsPage, handler);
    await fake.deliver(resultsPage.name, { value: { of: 'input', from: 0, count: 1 } });
    await settle();
    expect(handler).not.toHaveBeenCalled();
    expect(fake.replies).toEqual([]);
  });

  it('starts the next request before the last one settles', async () => {
    const fake = fakeIsolateBus();
    const started: string[] = [];
    const release: (() => void)[] = [];
    fromIsolateBus(fake.bus, new AbortController().signal).respond(resultsPage, (_, { id }) => {
      started.push(id);
      return new Promise((resolve) => release.push(() => resolve(page(0))));
    });
    const ask = { of: 'input', from: 0, count: 1 };
    await fake.deliver(resultsPage.name, { value: ask, req: { from: 'editor', id: 'a' } });
    await fake.deliver(resultsPage.name, { value: ask, req: { from: 'editor', id: 'b' } });
    expect(started).toEqual(['a', 'b']);
    for (const done of release) done();
    await settle();
    expect(fake.replies.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('sends nothing for a handler that throws, and logs it', async () => {
    const fake = fakeIsolateBus();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    fromIsolateBus(fake.bus, new AbortController().signal).respond(resultsPage, () => {
      throw new Error('no page');
    });
    await fake.deliver(resultsPage.name, {
      value: { of: 'input', from: 0, count: 1 },
      req: { from: 'editor', id: 'x' },
    });
    await settle();
    expect(fake.replies).toEqual([]);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it('aborts the signal and sends nothing once the isolate shuts down', async () => {
    const fake = fakeIsolateBus();
    const shutdown = new AbortController();
    let signal: AbortSignal | undefined;
    let finish: (() => void) | undefined;
    fromIsolateBus(fake.bus, shutdown.signal).respond(resultsPage, (_, info) => {
      signal = info.signal;
      return new Promise((resolve) => (finish = () => resolve(page(0))));
    });
    await fake.deliver(resultsPage.name, {
      value: { of: 'input', from: 0, count: 1 },
      req: { from: 'editor', id: 'x' },
    });
    shutdown.abort();
    expect(signal?.aborted).toBe(true);
    finish?.();
    await settle();
    expect(fake.replies).toEqual([]);
  });
});

describe('fromKernel', () => {
  it('passes the kernel calls through and answers no request yet', async () => {
    const subscribe = vi.fn(() => () => {});
    const request = vi.fn(() => Promise.resolve(page(5)));
    const bus = fromKernel({
      publish: async () => {},
      watch: () => () => {},
      subscribe,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake answers every topic with a page
      request: request as never,
    });
    bus.subscribe(resultsPage, () => {}, { from: 'earliest' });
    expect(subscribe).toHaveBeenCalledOnce();
    expect(subscribe.mock.calls[0]).toContainEqual({ from: 'earliest' });
    const asked = { of: 'input' as const, from: 5, count: 10 };
    await expect(bus.request(resultsPage, asked, { timeoutMs: 1_000 })).resolves.toEqual(page(5));
    expect(request).toHaveBeenCalledWith(resultsPage, asked, { timeoutMs: 1_000 });
    const off = bus.respond(resultsPage, () => page(0));
    expect(subscribe).toHaveBeenCalledOnce();
    expect(() => off()).not.toThrow();
  });
});
