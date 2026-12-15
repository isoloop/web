// The query box's marks for a publish (M9 A4b, decision 90): `data-plan`
// names the last plan the bus took, and `data-publish-failed` says the last
// publish was refused. The box is rendered as a function, with Preact's hooks
// replaced by a small store, so no DOM is needed: each render reads the state
// the last one left, as Preact's would.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The hooks' state, by call order within a render, as Preact keeps it. */
const store: { slots: unknown[]; next: number } = { slots: [], next: 0 };

vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const at = store.next++;
    if (!(at in store.slots)) store.slots[at] = init;
    return [
      store.slots[at],
      (value: unknown) => {
        store.slots[at] = value;
      },
    ];
  },
  useMemo: (make: () => unknown) => {
    const at = store.next++;
    if (!(at in store.slots)) store.slots[at] = make();
    return store.slots[at];
  },
  useEffect: () => undefined,
}));

const { QueryBox } = await import('./QueryBox.tsx');
const { PUBLISH_AFTER_MS } = await import('./publish.ts');

const isFn = (value: unknown): value is (arg: unknown) => unknown => typeof value === 'function';

type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'props' in value;

/** The first node in the tree whose props pass `test`. */
function find(node: unknown, test: (props: Record<string, unknown>) => boolean): Node | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, test);
      if (hit) return hit;
    }
    return undefined;
  }
  if (!isNode(node)) return undefined;
  if (test(node.props)) return node;
  return find(node.props.children, test);
}

/** Renders the box with `publish`, reading the state the last render left. */
function render(publish: (value: { planId: string }) => Promise<void>): Node {
  store.next = 0;
  const tree: unknown = QueryBox({ publish });
  const root = find(tree, (props) => 'data-query' in props);
  if (!root) throw new Error('no query box');
  return root;
}

/** Types `text`, as the field's `input` event hands it, then lets the pause pass. */
async function type(root: Node, text: string): Promise<void> {
  const input = find(root, (props) => props['name'] === 'query');
  const onInput = input?.props['onInput'];
  if (!isFn(onInput)) throw new Error('no query field');
  onInput({ currentTarget: { value: text } });
  await vi.advanceTimersByTimeAsync(PUBLISH_AFTER_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
  store.slots = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe('QueryBox', () => {
  it('marks a refused publish, and keeps naming the plan the bus took', async () => {
    const sent: string[] = [];
    let refuse = false;
    const publish = (value: { planId: string }): Promise<void> => {
      sent.push(value.planId);
      return refuse ? Promise.reject(new Error('bus_unavailable')) : Promise.resolve();
    };

    await type(render(publish), 'n=5');
    let root = render(publish);
    const accepted = sent.at(-1);
    expect(accepted).toBeDefined();
    expect(root.props['data-plan']).toBe(accepted);
    expect(root.props['data-publish-failed']).toBeUndefined();

    refuse = true;
    await type(root, 'n=6');
    root = render(publish);
    expect(sent).toHaveLength(2);
    expect(sent[1]).not.toBe(accepted);
    expect(root.props['data-publish-failed']).toBe('');
    // The refused plan isn't named: the output still follows the accepted one.
    expect(root.props['data-plan']).toBe(accepted);

    // The next plan the bus takes clears the mark.
    refuse = false;
    await type(root, 'n=7');
    root = render(publish);
    expect(root.props['data-publish-failed']).toBeUndefined();
    expect(root.props['data-plan']).toBe(sent.at(-1));
  });
});
