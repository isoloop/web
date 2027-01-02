// Counts the reads of files the page and its workers make, and slows them or
// makes them fail: an output that starts again reads the file again. Also drops
// the engine's page replies.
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

/**
 * Drops the engine's page replies that have `text` in them, as if it crashed
 * before it sent them: with real timing that moment is too short to hit
 * (isoloop/web#520). In native + worker a restarted engine gets a new worker,
 * which sends as usual. In the default build the bus's worker drops them too,
 * so it goes on after the engine restarts.
 */
export const dropReplies = (page: Page, text: string) =>
  Promise.all(
    page.workers().map((w) =>
      w.evaluate((want) => {
        Reflect.set(globalThis, 'dropped', 0);
        // A worker's own postMessage (native + worker), and a port's (the bus).
        for (const target of [globalThis, MessagePort.prototype]) {
          const post: unknown = Reflect.get(target, 'postMessage');
          if (typeof post !== 'function') continue;
          Reflect.set(target, 'postMessage', function drop(this: unknown, ...args: unknown[]) {
            let sent = '';
            try {
              sent = JSON.stringify(args[0]) ?? '';
            } catch {
              // Not a page reply: those are plain data.
            }
            if (sent.includes('"lines":[') && sent.includes(want)) {
              Reflect.set(globalThis, 'dropped', Number(Reflect.get(globalThis, 'dropped')) + 1);
              return;
            }
            Reflect.apply(post, this ?? globalThis, args);
          });
        }
      }, text),
    ),
  );

/** How many replies {@link dropReplies} has dropped. */
export const dropped = async (page: Page): Promise<number> => {
  const each = await Promise.all(
    page.workers().map((w) => w.evaluate(() => Number(Reflect.get(globalThis, 'dropped') ?? 0))),
  );
  return each.reduce((a, b) => a + b, 0);
};
