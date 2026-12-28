// The engine killed while it holds a sync access handle on its output file
// (isoloop/web#424, item 5), in the Isoloop build (engine.spec.ts) and in
// native + worker (crash.spec.ts): a shim in the engine remote's entry holds
// the handle, and the page presses the engine's Crash control meanwhile. A
// second shim, `pendingShim`, has it killed earlier: while the browser hasn't
// answered the call that opens the file (isoloop/web#462).
import type { Page } from '@playwright/test';

/** The BroadcastChannel the held-handle shim and the page talk on. */
export const HELD_CHANNEL = 'editor-e2e-held-output';
/** Kills while the engine holds its output handle: the most the kernel restarts in a minute. */
export const HELD_KILLS = 3;

/**
 * Prepended to the engine remote's entry, test only, which the engine's
 * worker loads before its code. On every third sync
 * access handle the engine opens on an output file (`<id>.ndjson`), it takes
 * the handle, says so on HELD_CHANNEL, and waits for the page's answer
 * before giving it to the engine: `kill` never comes back, so the worker
 * dies holding the handle; `go` lets the engine carry on. So each kill lands
 * while the browser's handle is open, whatever the browser's timing.
 */
export const HELD_SHIM = `(() => {
  const proto = globalThis.FileSystemFileHandle && globalThis.FileSystemFileHandle.prototype;
  if (!proto || !proto.createSyncAccessHandle || globalThis.heldShim) return;
  globalThis.heldShim = true;
  const create = proto && proto.createSyncAccessHandle;
  if (!create) return;
  const channel = new BroadcastChannel(${JSON.stringify(HELD_CHANNEL)});
  let opens = 0;
  proto.createSyncAccessHandle = async function (...args) {
    const handle = await create.apply(this, args);
    if (!/^[^.]+\\.ndjson$/.test(this.name) || (opens += 1) % 3 !== 0) return handle;
    const answer = await new Promise((resolve) => {
      channel.onmessage = (e) => resolve(e.data);
      channel.postMessage('held');
    });
    if (answer === 'kill') await new Promise(() => {});
    return handle;
  };
})();
`;

/**
 * An init script: each time the held-handle shim says it holds a handle, the
 * page presses the engine's Crash control, `kills` times, then lets the
 * engine go on. The control is pressed once it's enabled: a press on a
 * disabled button does nothing.
 */
export function crashOnHeld({ channel, kills }: { channel: string; kills: number }): void {
  const held = { asked: 0, killed: 0 };
  Reflect.set(globalThis, 'held', held);
  const talk = new BroadcastChannel(channel);
  const press = (): void => {
    const button = document.querySelector('[data-controls="engine"] button[name="crash"]');
    if (button instanceof HTMLButtonElement && !button.disabled) button.click();
    else setTimeout(press, 20);
  };
  talk.addEventListener('message', (e: MessageEvent) => {
    if (e.data !== 'held') return;
    held.asked += 1;
    if (held.killed >= kills) {
      talk.postMessage('go');
      return;
    }
    held.killed += 1;
    press();
  });
}

/** What {@link crashOnHeld} counted. */
export const heldOf = (page: Page) =>
  page.evaluate(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by crashOnHeld
    () => Reflect.get(globalThis, 'held') as { asked: number; killed: number },
  );

/** The BroadcastChannel {@link pendingShim} and the page talk on. */
export const PENDING_CHANNEL = 'editor-e2e-pending-output';

/**
 * Prepended to the engine remote's entry, test only, as HELD_SHIM is: it
 * kills the engine while an open of its output file is still in flight
 * (isoloop/web#462), where HELD_SHIM kills it holding the handle. On the
 * third open of an output file the shim asks the page first, and on its word
 * calls `createSyncAccessHandle` in a task that keeps the thread busy from
 * then on. The browser's answer can't be taken in then, so the open is in
 * flight for as long as the thread is busy, however fast or slow the machine
 * is, and the page presses Crash meanwhile.
 *
 * What keeps the thread busy:
 * - `loop`: a loop in the shim;
 * - `block`: the engine's own Block control, which the page presses. Its
 *   loop (`busy` in editor-contracts) reads `performance.now()` first, and
 *   the engine, waiting for the open, reads it nowhere else, so the shim
 *   starts the open at that call.
 */
export const pendingShim = (busy: 'loop' | 'block'): string => `(() => {
  const proto = globalThis.FileSystemFileHandle && globalThis.FileSystemFileHandle.prototype;
  if (!proto || !proto.createSyncAccessHandle || globalThis.pendingShim) return;
  globalThis.pendingShim = true;
  const create = proto.createSyncAccessHandle;
  const channel = new BroadcastChannel(${JSON.stringify(PENDING_CHANNEL)});
  const now = performance.now.bind(performance);
  // The open that waits for the block, while there is one.
  let onBlock;
  performance.now = () => {
    const start = onBlock;
    onBlock = undefined;
    if (start) start();
    return now();
  };
  let opens = 0;
  proto.createSyncAccessHandle = async function (...args) {
    if (!/^[^.]+\\.ndjson$/.test(this.name) || (opens += 1) !== 3) return create.apply(this, args);
    return new Promise((resolve) => {
      const start = () => {
        const opening = create.apply(this, args);
        channel.postMessage('pending');
        // Never said when the kill finds the open in flight.
        const settled = () => channel.postMessage('settled');
        opening.then(settled, settled);
        resolve(opening);
      };
      channel.onmessage = (e) => {
        if (e.data === 'go') {
          onBlock = undefined;
          resolve(create.apply(this, args));
        } else if (e.data === 'open') {
          start();
          // Ended by the kill; the limit is for a kill that never comes.
          const until = now() + 10_000;
          while (now() < until);
        }
      };
      if (${busy === 'block'}) onBlock = start;
      channel.postMessage('ask');
    });
  };
})();
`;

/**
 * An init script for {@link pendingShim}: the first time the shim asks, it
 * has the open started and the thread kept busy, by the shim's loop or by
 * the engine's Block control, and presses Crash once the open is in flight.
 * After that the engine goes on.
 */
export function crashOnPending({
  channel,
  busy,
}: {
  channel: string;
  busy: 'loop' | 'block';
}): void {
  const pending = { asked: 0, killed: 0, settled: 0 };
  Reflect.set(globalThis, 'pending', pending);
  const talk = new BroadcastChannel(channel);
  const press = (name: 'block' | 'crash'): void => {
    const button = document.querySelector(`[data-controls="engine"] button[name="${name}"]`);
    if (button instanceof HTMLButtonElement && !button.disabled) button.click();
    else setTimeout(() => press(name), 20);
  };
  talk.addEventListener('message', (e: MessageEvent) => {
    if (e.data === 'ask') {
      pending.asked += 1;
      if (pending.killed > 0) talk.postMessage('go');
      else if (busy === 'loop') talk.postMessage('open');
      else press('block');
    }
    if (e.data === 'settled') pending.settled += 1;
    if (e.data === 'pending') {
      pending.killed += 1;
      press('crash');
    }
  });
}

/** What {@link crashOnPending} counted; `settled` counts opens that ended before the kill. */
export const pendingOf = (page: Page) =>
  page.evaluate(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by crashOnPending
    () => Reflect.get(globalThis, 'pending') as { asked: number; killed: number; settled: number },
  );
