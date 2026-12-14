// The engine killed while it holds a sync access handle on its output file
// (isoloop/web#424, item 5), in the Isoloop build (engine.spec.ts) and in
// native + worker (crash.spec.ts): a shim in the engine remote's entry holds
// the handle, and the page presses the engine's Crash control meanwhile.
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
