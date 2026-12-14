// The isolate editor's two ways to read `parse.stats` (decisions 14 and 99),
// with the Preact adapter's hooks stood in for: `?read=topic` must call
// `useTopic` from `earliest`, and the default a watch on the keyless record.
import { parseStats } from 'editor-contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({
  useTopic: vi.fn(() => 'from useTopic'),
  useWatch: vi.fn(() => 'from useWatch'),
}));

vi.mock('@isoloop/preact', () => ({
  defineIsolate: (root: unknown) => root,
  useIsolate: vi.fn(),
  usePublish: vi.fn(),
  useRequest: vi.fn(),
  useTopic: hooks.useTopic,
  useWatch: hooks.useWatch,
}));

const { STATS_READERS } = await import('./Editor.isolate.tsx');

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
