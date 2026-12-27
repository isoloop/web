// Counts the reads of files the page and its workers make, and slows them or
// makes them fail: an output that starts again reads the file again.
import type { Page } from '@playwright/test';

const READ_MS = 500;

/** Run in one thread: counts its reads of files in `reads`, and slows them or makes them fail. */
function patchReads({ fail, ms }: { fail: boolean; ms: number }): void {
  // oxlint-disable-next-line typescript/unbound-method -- called on the blob below
  const read = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = async function arrayBuffer(this: Blob) {
    Reflect.set(globalThis, 'reads', Number(Reflect.get(globalThis, 'reads') ?? 0) + 1);
    if (fail) throw new DOMException('the file changed', 'NotReadableError');
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
    return read.call(this);
  };
}
const readsHere = (): number => Number(Reflect.get(globalThis, 'reads') ?? 0);

/**
 * Has the page and its workers count their reads of files, slowed or failing
 * as `how` says. A restarted part gets a new worker, which reads as usual.
 */
export async function reads(page: Page, how: 'count' | 'slow' | 'fail'): Promise<void> {
  const arg = { fail: how === 'fail', ms: how === 'slow' ? READ_MS : 0 };
  await Promise.all([
    page.evaluate(patchReads, arg),
    ...page.workers().map((w) => w.evaluate(patchReads, arg)),
  ]);
}

/** How many reads {@link reads} has counted, in the page and the workers there are now. */
export async function readsSoFar(page: Page): Promise<number> {
  const all = await Promise.all([
    page.evaluate(readsHere),
    ...page.workers().map((w) => w.evaluate(readsHere)),
  ]);
  return all.reduce((a, b) => a + b, 0);
}
