// When the query box publishes (M9 A4b, decision 90): it compiles on every
// keystroke, so its error shows at once, but publishes a valid plan only once
// typing pauses, since each plan restarts the output at its top (decision 88).

import type { QueryPlan } from '../../../engine/src/contract/plan.ts';
import { compileQuery, type QueryResult } from './compile.ts';
import { withPlanId } from './plan-id.ts';

/**
 * How long typing must pause before a valid query is published, in ms. A chosen
 * value, not a measured one: long enough that a word typed at an even pace
 * usually publishes once, not once per letter. Each prefix (`level=e`,
 * `level=er`, …) compiles, and the output should still follow soon after the
 * last key. The keystroke itself waits for none of it: compiling and the
 * inline error are per keystroke.
 */
export const PUBLISH_AFTER_MS = 400;

/** What the query box publishes on `query`: a plan and its fresh `planId`. */
export type PublishedPlan = QueryPlan & { planId: string };

/** The query box's publishing, apart from the page. */
export interface QueryPublisher {
  /**
   * Compiles `text`; a valid plan is published once `update` isn't called
   * again for the delay. Nothing is published for text that is still being
   * composed (`composing`, as with an IME): the next `update` without it does.
   */
  update: (text: string, composing?: boolean) => QueryResult;
  /**
   * Takes the query the output already follows, which an editor before this
   * one published, as the last one published: typing the same plan then
   * publishes nothing. Changes nothing once this publisher has published.
   * @returns Whether it was taken.
   */
  restore: (saved: PublishedPlan) => boolean;
  /** Drops a publish that hasn't happened yet. */
  stop: () => void;
}

/** The same plan, whatever its keys' order: plans hold only arrays, objects and scalars. */
const sameKey = (plan: QueryPlan): string =>
  JSON.stringify(plan, (_key, value: unknown) =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );

/**
 * Compiles each version of the query box's text, and publishes a valid one
 * with a fresh `planId` ({@link withPlanId}) once `ms` pass with no other.
 * Each call drops the publish the last one set up, so a query that turns
 * invalid before the pause publishes nothing, and quick keystrokes publish
 * only the last. A plan the same as the last one published (a space added,
 * say) isn't published again, as it would restart the same output, unless
 * the bus refused it: then the same plan goes out again once typed again.
 * @param ms How long typing must pause: {@link PUBLISH_AFTER_MS} on the page.
 * @param publish Puts the value on `query`, with the text it was compiled from;
 *   settles once the bus took it or refused it.
 */
export function queryPublisher(
  ms: number,
  publish: (value: PublishedPlan, text: string) => Promise<void>,
): QueryPublisher {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: string | undefined;
  let published = false;
  const stop = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    update: (text, composing = false) => {
      stop();
      const result = compileQuery(text);
      if (result.ok && !composing) {
        const { plan } = result;
        timer = setTimeout(() => {
          timer = undefined;
          const key = sameKey(plan);
          if (key === last) return;
          last = key;
          published = true;
          publish(withPlanId(plan), text).catch(() => {
            if (last === key) last = undefined;
          });
        }, ms);
      }
      return result;
    },
    restore: ({ planId: _planId, ...plan }) => {
      if (published) return false;
      last = sameKey(plan);
      return true;
    },
    stop,
  };
}
