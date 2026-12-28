// The editor hands the error list its "missing errors" note (M9 A5b): once a
// parse is done and the list stays short of the errors the stats count, past
// MISSED_AFTER_MS, the list gets `missed`. The editor is rendered as a
// function, with Preact's hooks replaced by a small store that keeps state and
// runs an effect when its dependencies change, so no DOM is needed. Child
// components aren't rendered: the test reads the props the editor gives them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestPage } from '../viewer/pages.ts';

type Slot = { value?: unknown; deps?: readonly unknown[] | undefined };
const isFn = (value: unknown): value is (arg?: unknown) => unknown => typeof value === 'function';
const store: { slots: Slot[]; next: number } = { slots: [], next: 0 };

const changed = (slot: Slot, deps: readonly unknown[] | undefined): boolean =>
  deps === undefined ||
  slot.deps === undefined ||
  deps.length !== slot.deps.length ||
  deps.some((d, i) => !Object.is(d, slot.deps?.[i]));

vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const at = store.next++;
    const slot = (store.slots[at] ??= { value: isFn(init) ? init() : init });
    return [
      slot.value,
      (next: unknown) => {
        slot.value = isFn(next) ? next(slot.value) : next;
      },
    ];
  },
  useMemo: (make: () => unknown, deps?: readonly unknown[]) => {
    const at = store.next++;
    const slot = (store.slots[at] ??= {});
    if (changed(slot, deps)) {
      slot.value = make();
      slot.deps = deps;
    }
    return slot.value;
  },
  useCallback: (fn: unknown, deps?: readonly unknown[]) => {
    const at = store.next++;
    const slot = (store.slots[at] ??= {});
    if (changed(slot, deps)) {
      slot.value = fn;
      slot.deps = deps;
    }
    return slot.value;
  },
  useEffect: (effect: () => unknown, deps?: readonly unknown[]) => {
    const at = store.next++;
    const slot = (store.slots[at] ??= {});
    if (changed(slot, deps)) {
      slot.deps = deps;
      effect();
    }
  },
}));

const { Editor } = await import('./Editor.tsx');
const { ErrorList } = await import('../panels/ErrorList.tsx');
const { MISSED_AFTER_MS } = await import('../panels/errors.ts');

type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'props' in value;

/** The first node of `type` in the tree. */
function find(node: unknown, type: unknown): Node | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, type);
      if (hit) return hit;
    }
    return undefined;
  }
  if (!isNode(node)) return undefined;
  if (node.type === type) return node;
  return find(node.props.children, type);
}

// A parse that reached the file's end, whose stats count 5 errors; the
// errors topic hands the editor none of them, as when it no longer holds them.
const progress = { id: 'f1', size: 100, bytes: 100, lines: 10, reparsedBytes: 0 };
const stats = { records: 5, errors: 5, blank: 0 };
const noop = (): void => undefined;
const props = {
  where: 'isolate' as const,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a progress record for the test
  useProgress: () => progress as never,
  useRequestPage: () => vi.fn<RequestPage>(),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stats record for the test
  useStats: () => stats as never,
  useErrors: noop,
  usePublishQuery: () => async () => undefined,
  useBlock: noop,
};

const errorListProps = (): Record<string, unknown> => {
  store.next = 0;
  const list = find(Editor(props), ErrorList);
  if (!list) throw new Error('no error list');
  return list.props;
};

/** The top line's `data-engine`, and its text, on `record`. */
const topLine = (record?: object): unknown[] => {
  store.next = 0;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a progress record for the test
  const out = find(Editor({ ...props, useProgress: () => record as never }), 'output');
  return [out?.props['data-engine'], out?.props.children];
};

beforeEach(() => {
  vi.useFakeTimers();
  store.slots = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Editor', () => {
  it('hands the error list its missing-errors note once the list stays short', async () => {
    expect(errorListProps()['missed']).toBe(false);
    await vi.advanceTimersByTimeAsync(MISSED_AFTER_MS - 1);
    expect(errorListProps()['missed']).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(errorListProps()).toMatchObject({ missed: true, total: 5 });
  });

  it('says in its top line that the engine is stopped once only a reload helps, and ready until then', () => {
    expect(topLine()).toEqual(['waiting', 'waiting']);
    expect(topLine(progress)).toEqual(['ready', 'ready, 10 lines parsed']);
    // A restarted engine's first record names no file.
    expect(topLine({ ...progress, id: undefined, lines: 0 })).toEqual([
      'ready',
      'ready, 0 lines parsed',
    ]);
    // The engine still parses the next file opened after these.
    for (const blocked of ['open_elsewhere', 'no_space', 'failed'])
      expect(topLine({ ...progress, blocked })).toEqual(['ready', 'ready, 10 lines parsed']);
    expect(topLine({ ...progress, blocked: 'engine_down' })).toEqual([
      'stopped',
      'stopped, 10 lines parsed',
    ]);
  });
});
