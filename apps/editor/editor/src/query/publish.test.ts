import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryPlan } from '../../../engine/src/contract/plan.ts';
import { PUBLISH_AFTER_MS, queryPublisher, type PublishedPlan } from './publish.ts';

/** The plans published, without their ids. */
const plans = (published: readonly PublishedPlan[]): QueryPlan[] =>
  published.map((value) => {
    const plan: QueryPlan & { planId?: string } = { ...value };
    delete plan.planId;
    return plan;
  });

/** A publisher that records what it publishes. */
function publisher() {
  const published: PublishedPlan[] = [];
  const box = queryPublisher(PUBLISH_AFTER_MS, async (value) => {
    published.push(value);
  });
  return { box, published };
}

/** Types `text` one key at a time, `gapMs` apart, as the box's `input` events would come. */
function type(box: ReturnType<typeof publisher>['box'], text: string, gapMs: number): void {
  for (let i = 1; i <= text.length; i += 1) {
    box.update(text.slice(0, i));
    vi.advanceTimersByTime(gapMs);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the query box publishes (decision 90)', () => {
  it('publishes nothing for an invalid query, however long typing pauses', () => {
    const { box, published } = publisher();
    const result = box.update('level=a,b');
    expect(result.ok).toBe(false);
    vi.advanceTimersByTime(PUBLISH_AFTER_MS * 10);
    expect(published).toEqual([]);
  });

  it('publishes nothing when a valid query turns invalid before the pause', () => {
    const { box, published } = publisher();
    expect(box.update('level=a').ok).toBe(true);
    vi.advanceTimersByTime(PUBLISH_AFTER_MS - 1);
    expect(box.update('level=a,').ok).toBe(false);
    vi.advanceTimersByTime(PUBLISH_AFTER_MS * 10);
    expect(published).toEqual([]);
  });

  it('publishes one plan for quick keystrokes, the last text, once typing pauses', () => {
    const { box, published } = publisher();
    // Every prefix of this from `level=e` on compiles, so each keystroke would publish without the wait.
    type(box, 'level=error | count by service', 150);
    expect(published).toEqual([]);
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    expect(plans(published)).toEqual([
      {
        filter: [{ field: 'level', eq: 'error' }],
        groupBy: ['service'],
        aggregate: { count: { fn: 'count' } },
      },
    ]);
    expect(published[0]?.planId).toEqual(expect.any(String));
  });

  it('waits the full delay after the last keystroke, not after the first', () => {
    const { box, published } = publisher();
    box.update('a=1');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS - 1);
    box.update('a=12');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS - 1);
    expect(published).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(plans(published)).toEqual([{ filter: [{ field: 'a', eq: 12 }] }]);
  });

  it('publishes each plan with a fresh planId', () => {
    const { box, published } = publisher();
    box.update('a=1');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    box.update('a=2');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    expect(published).toHaveLength(2);
    expect(published[0]?.planId).not.toBe(published[1]?.planId);
  });

  it("doesn't publish the same plan again, as it would restart the same output", () => {
    const { box, published } = publisher();
    box.update('a=1 | fields b');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    box.update('a=1  |  fields b ');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    expect(published).toHaveLength(1);
    // A different plan in between makes the first one new again.
    box.update('a=2');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    box.update('a=1 | fields b');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    expect(published).toHaveLength(3);
  });

  it('publishes the same plan again once typed again after the bus refused it', async () => {
    const tried: PublishedPlan[] = [];
    let refuse = true;
    const box = queryPublisher(PUBLISH_AFTER_MS, async (value) => {
      tried.push(value);
      if (refuse) throw new Error('bus_unavailable');
    });
    box.update('a=1');
    await vi.advanceTimersByTimeAsync(PUBLISH_AFTER_MS);
    refuse = false;
    box.update('a=1 ');
    await vi.advanceTimersByTimeAsync(PUBLISH_AFTER_MS);
    expect(plans(tried)).toEqual([
      { filter: [{ field: 'a', eq: 1 }] },
      { filter: [{ field: 'a', eq: 1 }] },
    ]);
  });

  it('publishes the empty query, every record as it is, once the box is cleared', () => {
    const { box, published } = publisher();
    box.update('a=1');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    box.update('');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS);
    expect(plans(published)).toEqual([{ filter: [{ field: 'a', eq: 1 }] }, {}]);
  });

  it('publishes nothing after stop', () => {
    const { box, published } = publisher();
    box.update('a=1');
    box.stop();
    vi.advanceTimersByTime(PUBLISH_AFTER_MS * 10);
    expect(published).toEqual([]);
  });
});
