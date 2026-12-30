import type { KernelEvents } from '@isoloop/host';
import { describe, expect, it } from 'vitest';
import { watchBusDown } from './bus-down.ts';

const NOTHING = (): void => {};

function watch() {
  let emit: (e: KernelEvents['bus:failed']) => void = NOTHING;
  const busDown = watchBusDown({
    on: (event, fn) => {
      expect(event).toBe('bus:failed');
      emit = fn;
      return () => {};
    },
  });
  return { busDown, emit: (e: KernelEvents['bus:failed']) => emit(e) };
}

describe('watchBusDown (isoloop/web#547)', () => {
  it('says so once the bus crashed past the restart limit, also to one who reads later', () => {
    const { busDown, emit } = watch();
    let heard = 0;
    const off = busDown.subscribe(() => (heard += 1));
    expect(busDown.get()).toBe(false);
    emit({ reason: 'error', message: 'the bus crashed' });
    expect(busDown.get()).toBe(true);
    expect(heard).toBe(1);
    emit({ reason: 'error', message: 'again' });
    expect(heard).toBe(1);
    off();
  });

  it('leaves out a bus whose contracts couldn’t be used: each part says why it failed', () => {
    const { busDown, emit } = watch();
    let heard = 0;
    busDown.subscribe(() => (heard += 1));
    emit({ code: 'contracts_failed', message: 'no contracts' });
    expect(busDown.get()).toBe(false);
    expect(heard).toBe(0);
  });
});
