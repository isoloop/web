import { BLOCK_MS, busy, partBlock } from 'editor-contracts';
import type { EditorBus } from 'editor-contracts/bus';
import { describe, expect, it, vi } from 'vitest';
import { blockOnRequest } from './block.ts';

// The block control's busy loop, counted instead of run: 3 s a call.
vi.mock('editor-contracts/values', async (importOriginal) => ({
  ...(await importOriginal<typeof import('editor-contracts/values')>()),
  busy: vi.fn(),
}));

type Block = { part: 'engine' | 'editor' };

/** `part.block` on a bus that keeps its log: `earliest` replays it, `latest` doesn't. */
function blockBus() {
  const log: Block[] = [];
  const subs = new Set<(r: { value: Block }) => void>();
  const bus: Pick<EditorBus, 'subscribe'> = {
    subscribe(topic, fn, opts) {
      expect(topic.name).toBe(partBlock.name);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the records are part.block's
      const sub = fn as unknown as (r: { value: Block }) => void;
      if (opts?.from !== 'latest') for (const value of log) sub({ value });
      subs.add(sub);
      return () => subs.delete(sub);
    },
  };
  const publish = (value: Block): void => {
    log.push(value);
    for (const sub of subs) sub({ value });
  };
  return { bus, publish };
}

describe('the editor’s block control (decisions 12 and 95)', () => {
  it('blocks on part.block naming the editor, from latest only', () => {
    vi.mocked(busy).mockClear();
    const { bus, publish } = blockBus();
    // From before this editor started, as before a restart: not read.
    publish({ part: 'editor' });
    const stop = blockOnRequest(bus);
    expect(busy).not.toHaveBeenCalled();
    publish({ part: 'engine' });
    expect(busy).not.toHaveBeenCalled();
    publish({ part: 'editor' });
    expect(busy).toHaveBeenCalledExactlyOnceWith(BLOCK_MS);
    stop();
    publish({ part: 'editor' });
    expect(busy).toHaveBeenCalledOnce();
  });
});
