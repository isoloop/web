// A `Source` over an isolate's bus: stream names become topics.
import type { BusClient } from '@isoloop/runtime';
import type { TopicRef } from '@isoloop/protocol';
import type { Source, StreamName } from '../core/streams';
import * as T from './topics';

/** Each stream's topic. */
export const TOPICS: Record<StreamName, TopicRef<unknown, unknown, unknown, unknown>> = {
  trades: T.trades,
  book: T.book,
  prices: T.prices,
  aggregates: T.aggregates,
  alertRules: T.alertRules,
  alerts: T.alerts,
  filters: T.filters,
  noise: T.noise,
  stats: T.stats,
  correlations: T.correlations,
  depth: T.depth,
  timings: T.timings,
};

/**
 * Publishes an isolate keeps waiting for the bus's answer, at most. Its bus
 * client rejects a publish past 1,000 unanswered calls with
 * `bus_unavailable`, and the replay catching up after its worker was held up
 * sends more than that in one go (web#366). Past this many, publishes wait
 * here, in order, until answers come back.
 */
export const MAX_IN_FLIGHT = 500;

type Gate = { inFlight: number; waiting: (() => void)[] };
/** One gate per bus client: every `Source` over it shares the client's limit. */
const gates = new WeakMap<BusClient, Gate>();

function gateOf(bus: BusClient): Gate {
  let g = gates.get(bus);
  if (!g) {
    g = { inFlight: 0, waiting: [] };
    gates.set(bus, g);
  }
  return g;
}

/** Sends `call` now if fewer than `MAX_IN_FLIGHT` are unanswered, else once enough are. */
function gated(g: Gate, call: () => Promise<unknown>): void {
  const run = (): void => {
    g.inFlight++;
    void call()
      .catch(() => undefined)
      .finally(() => {
        g.inFlight--;
        g.waiting.shift()?.();
      });
  };
  if (g.inFlight < MAX_IN_FLIGHT && g.waiting.length === 0) run();
  else g.waiting.push(run);
}

export function busSource(bus: BusClient): Source {
  const gate = gateOf(bus);
  return {
    subscribe: (stream, fn, from) =>
      bus.subscribe(
        TOPICS[stream],
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the bus validated the record against the stream's schema
        (r) => fn(r as Parameters<typeof fn>[0]),
        { from },
      ),
    publish: (stream, value, key) => {
      gated(gate, () => bus.publish(TOPICS[stream], value, key === undefined ? {} : { key }));
    },
  };
}
