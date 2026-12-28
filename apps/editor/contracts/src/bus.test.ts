import type { ReplyOutputOf } from '@isoloop/bus';
import type { TypedRecord } from '@isoloop/protocol';
import { describe, expect, it, vi } from 'vitest';
import {
  fromIsolateBus,
  fromKernel,
  holdResponder,
  type HeldResponder,
  type IsolateBus,
  type KernelBus,
  type KernelRespondInfo,
  type RespondInfo,
} from './bus.ts';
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

/** A kernel's `respond` that keeps one handler per topic and throws for a second, as the kernel does. */
function fakeRespond() {
  const handlers = new Map<string, (value: unknown, request: KernelRespondInfo) => unknown>();
  const respond: KernelBus['respond'] = (topic, handler) => {
    if (handlers.has(topic.name)) throw new Error(`${topic.name} already has a host responder`);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake asks with whatever a test hands it
    handlers.set(topic.name, handler as (value: unknown, request: KernelRespondInfo) => unknown);
    return () => handlers.delete(topic.name);
  };
  /** Asks `topic` as the bus would, with a fresh request. */
  const ask = (topic: string, value: unknown, signal = new AbortController().signal) => {
    const handler = handlers.get(topic);
    if (!handler) throw new Error(`no responder on ${topic}`);
    return Promise.resolve(
      handler(value, { id: 'r1', from: 'editor', via: undefined, key: 'k', signal }),
    );
  };
  return { respond, handlers, ask };
}

const asked = { of: 'input' as const, from: 2, count: 1 };

describe('holdResponder', () => {
  it('registers the host responder at once, and forwards to the handler attached', async () => {
    const kernel = fakeRespond();
    const held = holdResponder(kernel, resultsPage);
    expect(kernel.handlers.has(resultsPage.name)).toBe(true);
    const seen: Omit<RespondInfo, 'signal'>[] = [];
    held.attach((value: { from: number }, { id, from, key, via }) => {
      seen.push({ id, from, ...(key === undefined ? {} : { key }), ...(via ? { via } : {}) });
      return page(value.from);
    });
    await expect(kernel.ask(resultsPage.name, asked)).resolves.toEqual(page(2));
    // `via` left out when the kernel says undefined, as in an isolate.
    expect(seen).toEqual([{ id: 'r1', from: 'editor', key: 'k' }]);
  });

  it('holds a request that comes before the part attaches, then answers it', async () => {
    const kernel = fakeRespond();
    const held = holdResponder(kernel, resultsPage);
    const early = kernel.ask(resultsPage.name, asked);
    await settle();
    held.attach(() => page(7));
    await expect(early).resolves.toEqual(page(7));
  });

  it('rejects waiting and new requests when the part fails to load, until one attaches', async () => {
    const kernel = fakeRespond();
    const held = holdResponder(kernel, resultsPage);
    const early = kernel.ask(resultsPage.name, asked);
    const failure = new Error('the engine did not load');
    held.fail(failure);
    await expect(early).rejects.toBe(failure);
    await expect(kernel.ask(resultsPage.name, asked)).rejects.toBe(failure);
    held.attach(() => page(1));
    await expect(kernel.ask(resultsPage.name, asked)).resolves.toEqual(page(1));
  });

  it('rejects a waiting request whose signal aborts', async () => {
    const kernel = fakeRespond();
    holdResponder(kernel, resultsPage);
    const controller = new AbortController();
    const waiting = kernel.ask(resultsPage.name, asked, controller.signal);
    controller.abort(new Error('the bus died'));
    await expect(waiting).rejects.toThrow('the bus died');
  });

  it('detaches only its own handler, so a stop after a restart leaves the new one', async () => {
    const kernel = fakeRespond();
    const held = holdResponder(kernel, resultsPage);
    const offFirst = held.attach(() => page(1));
    held.attach(() => page(2));
    offFirst();
    await expect(kernel.ask(resultsPage.name, asked)).resolves.toEqual(page(2));
  });

  it('keeps a request that comes after a detach waiting for the next handler', async () => {
    const kernel = fakeRespond();
    const held = holdResponder(kernel, resultsPage);
    held.attach(() => page(1))();
    const waiting = kernel.ask(resultsPage.name, asked);
    held.attach(() => page(3));
    await expect(waiting).resolves.toEqual(page(3));
  });
});

/** The kernel's calls as mocks, with `respond`. */
const kernelWith = (respond: KernelBus['respond']) => {
  const subscribe = vi.fn(() => () => {});
  const request = vi.fn(() => Promise.resolve(page(5)));
  const crashes = new Set<() => void>();
  const bus = fromKernel({
    publish: async () => {},
    watch: () => () => {},
    subscribe,
    on: (_event, fn) => {
      crashes.add(fn);
      return () => crashes.delete(fn);
    },
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake answers every topic with a page
    request: request as never,
    respond,
  });
  return { bus, subscribe, request, crashes };
};

describe('fromKernel', () => {
  it('passes the kernel calls through', async () => {
    const { bus, subscribe, request } = kernelWith(fakeRespond().respond);
    bus.subscribe(resultsPage, () => {}, { from: 'earliest' });
    expect(subscribe).toHaveBeenCalledOnce();
    expect(subscribe.mock.calls[0]).toContainEqual({ from: 'earliest' });
    const ask = { of: 'input' as const, from: 5, count: 10 };
    await expect(bus.request(resultsPage, ask, { timeoutMs: 1_000 })).resolves.toEqual(page(5));
    expect(request).toHaveBeenCalledWith(resultsPage, ask, { timeoutMs: 1_000 });
  });

  it('runs a subscription’s onReset on each bus crash, until it ends', () => {
    const { bus, subscribe, crashes } = kernelWith(fakeRespond().respond);
    const onReset = vi.fn();
    bus.subscribe(resultsPage, () => {})();
    expect(crashes.size).toBe(0);
    const off = bus.subscribe(resultsPage, () => {}, { from: 'earliest', onReset });
    // The kernel has no such option.
    expect(subscribe.mock.calls.at(-1)).toContainEqual({ from: 'earliest' });
    for (const fn of crashes) fn();
    for (const fn of crashes) fn();
    expect(onReset).toHaveBeenCalledTimes(2);
    off();
    expect(crashes.size).toBe(0);
  });

  it('answers a topic with no held responder through kernel.respond', async () => {
    const kernel = fakeRespond();
    const { bus } = kernelWith(kernel.respond);
    const off = bus.respond(resultsPage, (value) => page(value.from));
    await expect(kernel.ask(resultsPage.name, asked)).resolves.toEqual(page(2));
    off();
    expect(kernel.handlers.has(resultsPage.name)).toBe(false);
  });

  it('attaches to a held responder, so the part can stop and start again', async () => {
    const kernel = fakeRespond();
    const held = holdResponder(kernel, resultsPage);
    const { bus } = fromKernelPair(kernel, held);
    // Each start calls respond again; a second kernel.respond would throw.
    for (const n of [1, 2]) {
      const off = bus.respond(resultsPage, () => page(n));
      // oxlint-disable-next-line eslint/no-await-in-loop -- one start after another
      await expect(kernel.ask(resultsPage.name, asked)).resolves.toEqual(page(n));
      off();
    }
    expect(kernel.handlers.has(resultsPage.name)).toBe(true);
  });
});

const fromKernelPair = (kernel: ReturnType<typeof fakeRespond>, held: HeldResponder) => ({
  bus: fromKernel(
    {
      publish: async () => {},
      watch: () => () => {},
      subscribe: () => () => {},
      request: () => Promise.reject(new Error('the fake asks nothing')),
      respond: kernel.respond,
      on: () => () => {},
    },
    [held],
  ),
});
