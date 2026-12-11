// What a remote's code needs of the bus, so the same code runs on the main
// thread and in an isolate (decision 7). An isolate's `ctx.bus` and the
// shell's kernel both have `publish`, `subscribe`, `watch` and `request`, with
// these signatures. `respond` answers a requestable topic (decision 71): in an
// isolate it is built on `ctx.bus` subscribe and reply (`fromIsolateBus`); on
// the main thread it waits for the kernel's own `kernel.respond`, and until
// then answers nothing (`fromKernel`).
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
   */
  subscribe<Out>(
    topic: TopicRef<any, Out, any, any>,
    fn: (r: TypedRecord<Out>) => void | Promise<void>,
    opts?: { from?: StartPosition },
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

/** The calls of the shell's kernel that {@link fromKernel} uses. */
export type KernelBus = Omit<EditorBus, 'respond'>;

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

/**
 * The shell's kernel as an {@link EditorBus}, for a remote on the main thread.
 * Its `respond` registers nothing yet: the kernel answers requests once it
 * has `kernel.respond` (isoloop ADR 0030), which the main-thread build wires
 * in (task A7). Until then a request for a main-thread engine gets no answer.
 */
export function fromKernel(kernel: KernelBus): EditorBus {
  return {
    publish: (topic, value, opts) => kernel.publish(topic, value, opts),
    subscribe: (topic, fn, opts) => kernel.subscribe(topic, fn, opts),
    request: (topic, value, opts) => kernel.request(topic, value, opts),
    watch: (topic, onView, opts) => kernel.watch(topic, onView, opts),
    respond: () => () => {},
  };
}
