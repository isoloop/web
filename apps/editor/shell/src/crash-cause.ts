// Why a part stopped, when the crash control caused its last crash (decision
// 98). The Isoloop build's status bar says the same as native + worker's:
// "the crash control ended its worker", not the kernel's message. The page
// remembers that it called `kill` for a part, and the `isolate:crash` that
// follows is then the control's; any other crash clears it. Its one import
// from Isoloop is a type, erased at build, so the native builds can use
// `CRASH_WHY` and still carry no Isoloop code.
import type { KernelEvents } from '@isoloop/host';

/** What the page says ended the worker when the crash control did. */
export const CRASH_WHY = 'the crash control ended its worker';

/** What the watch needs of the kernel. */
export type CrashKernel = {
  on(event: 'isolate:crash', fn: (e: KernelEvents['isolate:crash']) => void): () => void;
};

export interface CrashCause {
  /**
   * Runs the crash control's `kill` for `id`: a crash it causes, heard
   * before `kill` settles, is the control's.
   */
  kill(id: string, kill: () => Promise<void>): Promise<void>;
  /** Why `id` failed: `CRASH_WHY` if its last crash was the control's, else `error`. */
  why(id: string, error: unknown): unknown;
  stop(): void;
}

/** Made with the kernel, before any part is spawned, so no crash is missed. */
export function watchCrashCause(kernel: CrashKernel): CrashCause {
  /** Parts whose `kill` hasn't settled. */
  const killing = new Set<string>();
  /** Parts whose last crash the control caused. */
  const ours = new Set<string>();
  const off = kernel.on('isolate:crash', ({ id }) => {
    if (killing.delete(id)) ours.add(id);
    else ours.delete(id);
  });
  return {
    kill(id, kill) {
      killing.add(id);
      try {
        return kill().finally(() => killing.delete(id));
      } catch (e) {
        killing.delete(id);
        throw e;
      }
    },
    why: (id, error) => (ours.has(id) ? new Error(CRASH_WHY) : error),
    stop: off,
  };
}
