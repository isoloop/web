// The isolate editor's two ways to read `parse.stats` (decisions 14 and 99),
// with the Preact adapter's hooks stood in for: `?read=topic` must call
// `useTopic` from `earliest`, and the default a watch on the keyless record.
import { parseStats } from 'editor-contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({
  useTopic: vi.fn(() => 'from useTopic'),
  useWatch: vi.fn(() => 'from useWatch'),
  useIsolate: vi.fn(),
}));

vi.mock('@isoloop/preact', () => ({
  defineIsolate: (root: unknown) => root,
  useIsolate: hooks.useIsolate,
  usePublish: vi.fn(),
  useRequest: vi.fn(),
  useTopic: hooks.useTopic,
  useWatch: hooks.useWatch,
}));

// Root's own effects (its stylesheets) need a rendered component; the reader doesn't.
vi.mock('preact/hooks', async (original) => ({
  ...(await original<typeof import('preact/hooks')>()),
  useEffect: vi.fn(),
}));

const { default: Root, STATS_READERS } = await import('./Editor.isolate.tsx');

/** Renders the isolate's root once with `config`, and calls the stats hook it hands the editor. */
function readWith(config: unknown): unknown {
  hooks.useIsolate.mockReturnValue({ config, styles: vi.fn(), bus: {} });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the mocked defineIsolate returns the component
  const element = (Root as unknown as () => { props: { useStats: () => unknown } })();
  return element.props.useStats();
}

describe('the stats readers (decision 99)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reads with useTopic from earliest for `topic`', () => {
    expect(STATS_READERS.topic()).toBe('from useTopic');
    expect(hooks.useTopic).toHaveBeenCalledExactlyOnceWith(parseStats, { from: 'earliest' });
    expect(hooks.useWatch).not.toHaveBeenCalled();
  });

  it('reads with a watch on the keyless record for `watch`', () => {
    expect(STATS_READERS.watch()).toBe('from useWatch');
    expect(hooks.useWatch).toHaveBeenCalledExactlyOnceWith(parseStats, { key: null });
    expect(hooks.useTopic).not.toHaveBeenCalled();
  });
});

describe('the isolate editor picks its reader from its config (decision 99)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reads with useTopic from earliest for `{ read: "topic" }`', () => {
    expect(readWith({ read: 'topic' })).toBe('from useTopic');
    expect(hooks.useTopic).toHaveBeenCalledExactlyOnceWith(parseStats, { from: 'earliest' });
    expect(hooks.useWatch).not.toHaveBeenCalled();
  });

  it('reads with a watch for `{ read: "watch" }` and for no config', () => {
    for (const config of [{ read: 'watch' }, undefined]) {
      vi.clearAllMocks();
      expect(readWith(config)).toBe('from useWatch');
      expect(hooks.useWatch).toHaveBeenCalledExactlyOnceWith(parseStats, { key: null });
      expect(hooks.useTopic).not.toHaveBeenCalled();
    }
  });
});
