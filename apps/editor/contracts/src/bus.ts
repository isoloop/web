// What a remote's code needs of the bus, so the same code runs on the main
// thread and in an isolate (decision 7): an isolate's `ctx.bus` and the
// shell's kernel both have these calls, with these signatures.
import type { OnView, TopicRef, WatchOptions } from '@isoloop/protocol';

export interface EditorBus {
  /** Appends a record: `ctx.bus.publish` or `kernel.publish`. */
  publish<In>(
    topic: TopicRef<In, any, any, any>,
    value: In,
    opts?: { key?: string },
  ): Promise<void>;
  /** Reads a topic's current value per key: `ctx.bus.watch` or `kernel.watch`. @experimental */
  watch<Out>(
    topic: TopicRef<any, Out, any, any>,
    onView: OnView<Out>,
    opts?: WatchOptions,
  ): () => void;
}
