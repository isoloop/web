// What a remote's code needs of the bus, so the same code runs on the main
// thread and in an isolate (decision 7). An isolate's `ctx.bus` and the
// shell's kernel both have `publish`, `subscribe`, `watch` and `request`, with
// these signatures. `respond` answers a requestable topic (decision 71): in an
// isolate it is built on `ctx.bus` subscribe and reply (`fromIsolateBus`); on
// the main thread it is the kernel's own `kernel.respond` (isoloop ADR 0030),
// or a slot the shell registered with it ahead of the part (`holdResponder`,
// `fromKernel`).
import type {
  OnView,
  RequestVia,
  StartPosition,
  TopicRef,
  TypedRecord,
  WatchOptions,
} from '@isoloop/protocol';

/** What a `respond` handler gets with the request's value. */
export interface RespondInfo {
  /** The request's id: a request may come twice, so a handler gives the same answer to both. */
  id: string;
  /** Who asked: an isolate's id, or `'host'`. */
  from: string;
  /** The agent transport that made the call, if one did. */
  via?: RequestVia;
  /** The request record's key, if it has one. */
  key?: string;
  /** Aborts when the reply can no longer be delivered. */
  signal: AbortSignal;
}

export interface EditorBus {
  /** Appends a record: `ctx.bus.publish` or `kernel.publish`. */
  publish<In>(
    topic: TopicRef<In, any, any, any>,
    value: In,
    opts?: { key?: string },
  ): Promise<void>;
  /**
   * Delivers a topic's records in order: `ctx.bus.subscribe` or
   * `kernel.subscribe`. In an isolate the next record waits for `fn`'s
   * promise; on the main thread it doesn't, so a handler mustn't rely on it.
   *
   * `onReset` runs when the bus worker crashed and the topic, kept in memory,
   * starts again empty: before any record of the new bus. What it publishes
   * goes to the new bus, after what the old one never answered.
   */
  subscribe<Out>(
    topic: TopicRef<any, Out, any, any>,
    fn: (r: TypedRecord<Out>) => void | Promise<void>,
    opts?: { from?: StartPosition; onReset?: () => void },
  ): () => void;
  /**
   * Asks a requestable topic and waits for the first reply: `ctx.bus.request`
   * or `kernel.request`. Rejects with a `BusError`, `timeout` after
   * `timeoutMs` (default 30 s) among others.
   * @experimental
   */
  request<In, ROut>(
    topic: TopicRef<In, any, any, ROut>,
    value: In,
    opts?: { timeoutMs?: number },
  ): Promise<ROut>;
  /** Reads a topic's current value per key: `ctx.bus.watch` or `kernel.watch`. @experimental */
  watch<Out>(
    topic: TopicRef<any, Out, any, any>,
    onView: OnView<Out>,
    opts?: WatchOptions,
  ): () => void;
  /**
   * Answers each request on a requestable topic from now on, shaped like the
   * kernel's `respond`: the handler gets the request's value and what it
   * returns is the reply. Handlers start as requests arrive, several at once.
   * One that throws sends no reply; the caller times out.
   * @returns Stops new requests; handlers already running still reply.
   */
  respond<Out, RIn>(
    topic: TopicRef<any, Out, RIn, any>,
    handler: (value: Out, info: RespondInfo) => RIn | Promise<RIn>,
  ): () => void;
}

/** The calls of an isolate's `ctx.bus` that {@link fromIsolateBus} uses. */
export type IsolateBus = Omit<EditorBus, 'respond'> & {
  reply(record: TypedRecord<unknown>, value: unknown): Promise<void>;
};

/** What `kernel.respond` hands a handler with the request's value. */
export interface KernelRespondInfo {
  id: string;
  from: string;
  via: RequestVia | undefined;
  key: string | undefined;
  signal: AbortSignal;
}

/**
 * The calls of the shell's kernel that {@link fromKernel} and
 * {@link holdResponder} use. `kernel.subscribe` has no `onReset`: the kernel
 * says that the bus crashed with an event.
 */
export type KernelBus = Omit<EditorBus, 'respond' | 'subscribe'> & {
  subscribe<Out>(
    topic: TopicRef<any, Out, any, any>,
    fn: (r: TypedRecord<Out>) => void | Promise<void>,
    opts?: { from?: StartPosition },
  ): () => void;
  on(event: 'bus:crash', fn: () => void): () => void;
  respond<Out, RIn>(
    topic: TopicRef<any, Out, RIn, any>,
    handler: (value: Out, request: KernelRespondInfo) => RIn | Promise<RIn>,
  ): () => void;
};

const infoOf = ({ id, from, via, key, signal }: KernelRespondInfo): RespondInfo => ({
  id,
  from,
  ...(via === undefined ? {} : { via }),
  ...(key === undefined ? {} : { key }),
  signal,
});

/**
 * An isolate's `ctx.bus` as an {@link EditorBus}: `respond` subscribes from
 * `latest` and answers each request with `bus.reply`.
 * @param bus `ctx.bus`.
 * @param signal Aborts when the isolate shuts down: every handler's `signal`
 *   aborts with it, since no reply can be delivered after.
 */
export function fromIsolateBus(bus: IsolateBus, signal: AbortSignal): EditorBus {
  return {
    publish: (topic, value, opts) => bus.publish(topic, value, opts),
    subscribe: (topic, fn, opts) => bus.subscribe(topic, fn, opts),
    request: (topic, value, opts) => bus.request(topic, value, opts),
    watch: (topic, onView, opts) => bus.watch(topic, onView, opts),
    respond(topic, handler) {
      return bus.subscribe(topic, (record) => {
        const req = record.req;
        // A record published without `request` asks nothing.
        if (!req) return;
        const info: RespondInfo = {
          id: req.id,
          from: req.from,
          ...(req.via === undefined ? {} : { via: req.via }),
          ...(record.key === undefined ? {} : { key: record.key }),
          signal,
        };
        // Not awaited: the next request starts at once, as with the kernel's.
        void (async () => {
          try {
            const answer = await handler(record.value, info);
            if (!signal.aborted) await bus.reply(record, answer);
          } catch (e) {
            console.error(`respond on ${topic.name}: no reply to ${req.id}`, e);
          }
        })();
      });
    },
  };
}

const asError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

/** A part's handler for a topic, as {@link EditorBus.respond} takes it. */
type Handler = (value: any, info: RespondInfo) => unknown;

/**
 * A host responder registered before the part that answers it has loaded
 * (decisions 70 and 71): `kernel.respond` is called once, at once, with a
 * handler that forwards each request to the part's handler once it's
 * attached. The part can then load, stop and start again without a second
 * `kernel.respond`, which would throw `invalid` (ADR 0030, decision 2).
 *
 * Every forwarded request settles (ADR 0030, decision 6): a request that
 * comes before the part attaches waits for it; one waiting when the part
 * fails to load, or that comes after, rejects, until a handler is attached
 * again; one whose `signal` aborts while it waits rejects.
 */
export interface HeldResponder {
  /** The topic's name. */
  readonly topic: string;
  /**
   * Answers requests with `handler` from now on, the waiting ones first.
   * @returns Detaches it, if it's still the one attached. Requests it is
   *   already answering still get their replies; new ones wait.
   */
  attach(handler: Handler): () => void;
  /** The part didn't load: waiting requests reject with `error`, and new ones too, until `attach`. */
  fail(error: unknown): void;
  /** Calls the kernel's `off()`. */
  off(): void;
}

/**
 * Registers the host responder for `topic` on `kernel` now, before anything
 * that requests it starts (ADR 0030, decision 10), and holds its requests
 * for the part that answers them.
 * @throws What `kernel.respond` throws.
 */
export function holdResponder(
  kernel: Pick<KernelBus, 'respond'>,
  topic: TopicRef<any, any, any, any>,
): HeldResponder {
  let handler: Handler | undefined;
  let failure: { error: Error } | undefined;
  /** Requests waiting for a handler, or for the part to fail. */
  const waiting = new Set<{ go(h: Handler): void; stop(error: Error): void }>();

  const forward = (value: unknown, request: KernelRespondInfo): Promise<unknown> => {
    const info = infoOf(request);
    if (handler) return Promise.resolve(handler(value, info));
    if (failure) return Promise.reject(failure.error);
    return new Promise<Handler>((resolve, reject) => {
      const entry = {
        go: (h: Handler) => {
          done();
          resolve(h);
        },
        stop: (error: Error) => {
          done();
          reject(error);
        },
      };
      const aborted = (): void => entry.stop(asError(info.signal.reason));
      const done = (): void => {
        waiting.delete(entry);
        info.signal.removeEventListener('abort', aborted);
      };
      if (info.signal.aborted) {
        reject(asError(info.signal.reason));
        return;
      }
      waiting.add(entry);
      info.signal.addEventListener('abort', aborted, { once: true });
    }).then((h) => h(value, info));
  };

  const off = kernel.respond(topic, forward);
  return {
    topic: topic.name,
    attach(next) {
      handler = next;
      failure = undefined;
      for (const entry of waiting) entry.go(next);
      return () => {
        if (handler === next) handler = undefined;
      };
    },
    fail(error) {
      if (handler) return;
      failure = { error: asError(error) };
      for (const entry of waiting) entry.stop(failure.error);
    },
    off,
  };
}

/**
 * The shell's kernel as an {@link EditorBus}, for a remote on the main thread.
 * A subscription's `onReset` runs on the kernel's `bus:crash`: what the kernel
 * is given to publish from then on waits for the new bus.
 * Its `respond` attaches the handler to the held responder for the topic, if
 * the shell registered one ({@link holdResponder}), and otherwise calls
 * `kernel.respond`, which allows one host responder per topic.
 * @param kernel The shell's kernel.
 * @param held The responders the shell registered before the parts started.
 */
export function fromKernel(kernel: KernelBus, held: readonly HeldResponder[] = []): EditorBus {
  return {
    publish: (topic, value, opts) => kernel.publish(topic, value, opts),
    subscribe(topic, fn, { onReset, ...opts } = {}) {
      const offs = [
        kernel.subscribe(topic, fn, opts),
        ...(onReset ? [kernel.on('bus:crash', onReset)] : []),
      ];
      return () => {
        for (const off of offs) off();
      };
    },
    request: (topic, value, opts) => kernel.request(topic, value, opts),
    watch: (topic, onView, opts) => kernel.watch(topic, onView, opts),
    respond(topic, handler) {
      const slot = held.find((h) => h.topic === topic.name);
      if (slot) return slot.attach(handler);
      return kernel.respond(topic, (value, request) => handler(value, infoOf(request)));
    },
  };
}
