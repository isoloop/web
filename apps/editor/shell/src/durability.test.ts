import type { KernelEvents } from '@isoloop/host';
import { describe, expect, it } from 'vitest';
import { watchDurability } from './durability.ts';

const NOTHING = (): void => {};

describe('watchDurability', () => {
  it('keeps the reason that came before anyone read it, and tells later listeners', () => {
    let emit: (e: KernelEvents['bus:durability_degraded']) => void = NOTHING;
    const durability = watchDurability({
      on: (_event, fn) => {
        emit = fn;
        return () => {};
      },
    });
    expect(durability.get()).toBeUndefined();
    emit({ reason: 'another_tab' });
    // Read after the event: still there.
    expect(durability.get()).toBe('another_tab');
    let heard = 0;
    const off = durability.subscribe(() => (heard += 1));
    emit({ reason: 'open_failed' });
    expect(heard).toBe(1);
    expect(durability.get()).toBe('open_failed');
    off();
    emit({ reason: 'no_sync_access' });
    expect(heard).toBe(1);
  });
});
