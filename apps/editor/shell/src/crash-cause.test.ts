import type { KernelEvents } from '@isoloop/host';
import { describe, expect, it } from 'vitest';
import { CRASH_WHY, watchCrashCause, type CrashKernel } from './crash-cause.ts';

/** A kernel whose crashes the test sends. */
function crashKernel() {
  const heard = new Set<(e: KernelEvents['isolate:crash']) => void>();
  const kernel: CrashKernel = {
    on(_event, fn) {
      heard.add(fn);
      return () => heard.delete(fn);
    },
  };
  const crash = (id: string): void => {
    for (const fn of heard) fn({ id, reason: 'worker_error', message: 'killed' });
  };
  return { kernel, crash, heard };
}

const kernelSays = new Error('isolate "engine" failed (3 restarts in 60000 ms)');

describe('why a part stopped (Isoloop build)', () => {
  it('says the crash control ended its worker when the control caused the last crash', async () => {
    const { kernel, crash } = crashKernel();
    const cause = watchCrashCause(kernel);
    // The kernel's kill crashes the part before it settles, and the failure follows.
    await cause.kill('engine', () => {
      crash('engine');
      return Promise.resolve();
    });
    expect(cause.why('engine', kernelSays)).toEqual(new Error(CRASH_WHY));
    expect(CRASH_WHY).toBe('the crash control ended its worker');
  });

  it('keeps the kernel’s message when the last crash was not the control’s', async () => {
    const { kernel, crash } = crashKernel();
    const cause = watchCrashCause(kernel);
    await cause.kill('engine', () => {
      crash('engine');
      return Promise.resolve();
    });
    crash('engine');
    expect(cause.why('engine', kernelSays)).toBe(kernelSays);
  });

  it('counts no crash for a kill that did nothing', async () => {
    const { kernel, crash } = crashKernel();
    const cause = watchCrashCause(kernel);
    await cause.kill('engine', () => Promise.resolve());
    crash('engine');
    expect(cause.why('engine', kernelSays)).toBe(kernelSays);
  });

  it('keeps each part’s cause apart', async () => {
    const { kernel, crash } = crashKernel();
    const cause = watchCrashCause(kernel);
    await cause.kill('editor', () => {
      crash('editor');
      return Promise.resolve();
    });
    crash('engine');
    expect(cause.why('editor', kernelSays)).toEqual(new Error(CRASH_WHY));
    expect(cause.why('engine', kernelSays)).toBe(kernelSays);
  });

  it('forgets a kill that threw, and stops listening on stop', () => {
    const { kernel, crash, heard } = crashKernel();
    const cause = watchCrashCause(kernel);
    expect(() =>
      cause.kill('engine', () => {
        throw new Error('closed');
      }),
    ).toThrow('closed');
    crash('engine');
    expect(cause.why('engine', kernelSays)).toBe(kernelSays);
    cause.stop();
    expect(heard.size).toBe(0);
  });
});
