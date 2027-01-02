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

  it('publishes nothing while text is composed, and the last text a pause after it ends (isoloop/web#442)', () => {
    const { box, published } = publisher();
    box.update('msg=a');
    // The composition starts before the pause has passed, and its text stays for a while.
    expect(box.update('msg=ab', true).ok).toBe(true);
    vi.advanceTimersByTime(PUBLISH_AFTER_MS * 10);
    expect(published).toEqual([]);
    // An error shows while composing too.
    expect(box.update('msg=a,', true).ok).toBe(false);
    box.update('msg=abc');
    vi.advanceTimersByTime(PUBLISH_AFTER_MS - 1);
    expect(published).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(plans(published)).toEqual([{ filter: [{ field: 'msg', eq: 'abc' }] }]);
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

  it('publishes a plan with the text it was typed as', async () => {
    const sent: [PublishedPlan, string][] = [];
    const box = queryPublisher(PUBLISH_AFTER_MS, async (...args) => void sent.push(args));
    box.update(' a=1 ');
    await vi.advanceTimersByTimeAsync(PUBLISH_AFTER_MS);
    expect(sent.map(([, text]) => text)).toEqual([' a=1 ']);
    // Not in the value: a build with no bus passes that on to its engine.
    expect(plans(sent.map(([value]) => value))).toEqual([{ filter: [{ field: 'a', eq: 1 }] }]);
  });

  describe('after a restart, with the query from before (isoloop/web#539)', () => {
    const saved = {
      planId: 'p1',
      filter: [{ field: 'a', eq: 1 }],
      groupBy: ['b'],
      aggregate: { count: { fn: 'count' as const } },
    };

    it('takes it as published: the same query typed again publishes nothing', () => {
      const { box, published } = publisher();
      expect(box.restore(saved)).toBe(true);
      box.update('a=1 | count by  b');
      vi.advanceTimersByTime(PUBLISH_AFTER_MS);
      expect(published).toEqual([]);
      box.update('');
      vi.advanceTimersByTime(PUBLISH_AFTER_MS);
      expect(plans(published)).toEqual([{}]);
    });

    it('takes an empty query as published too', () => {
      const { box, published } = publisher();
      box.restore({ planId: 'p1' });
      box.update(' ');
      vi.advanceTimersByTime(PUBLISH_AFTER_MS);
      expect(published).toEqual([]);
    });

    it('publishes what was typed before it came, unless it is the same query', () => {
      for (const [text, count] of [
        ['a=2', 1],
        ['a=1 | count by b', 0],
      ] as const) {
        const { box, published } = publisher();
        box.update(text);
        expect(box.restore(saved)).toBe(true);
        vi.advanceTimersByTime(PUBLISH_AFTER_MS);
        expect(published).toHaveLength(count);
      }
    });

    it('takes the newest of several, and none once it has published itself', () => {
      const { box, published } = publisher();
      box.restore(saved);
      box.restore({ planId: 'p2', map: ['c'] });
      box.update('| fields c');
      vi.advanceTimersByTime(PUBLISH_AFTER_MS);
      expect(published).toEqual([]);
      box.update('a=2');
      vi.advanceTimersByTime(PUBLISH_AFTER_MS);
      expect(box.restore(saved)).toBe(false);
      box.update('a=2 ');
      vi.advanceTimersByTime(PUBLISH_AFTER_MS);
      expect(published).toHaveLength(1);
    });
  });

  it('publishes nothing after stop', () => {
    const { box, published } = publisher();
    box.update('a=1');
    box.stop();
    vi.advanceTimersByTime(PUBLISH_AFTER_MS * 10);
    expect(published).toEqual([]);
  });
});
