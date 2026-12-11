// The generator's OPFS directory as a `StagingDirectory` (src/generator.ts):
// sync access handles opened through `openHeld`, renames with `move`, and the
// finish lock taken with Web Locks. Apart from the isolate so its tests can
// run it on a fake directory.
import { openHeld, type HeldRetry, type StagingDirectory, type SyncWriter } from './generator.ts';

/** The part of `FileSystemDirectoryHandle` used here. */
export interface OpfsDirectory {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<object>;
  removeEntry(name: string): Promise<void>;
}

/** Runs `fn` holding the lock `name` alone: `navigator.locks.request` in exclusive mode. */
export type Exclusive = <T>(name: string, fn: () => Promise<T>) => Promise<T>;

const isWriter = (value: unknown): value is SyncWriter =>
  typeof value === 'object' &&
  value !== null &&
  ['write', 'truncate', 'flush', 'close'].every(
    (call) => typeof Reflect.get(value, call) === 'function',
  );

/**
 * `dir` as a {@link StagingDirectory}. A sync access handle is opened through
 * `openHeld`, so a part the killed worker of a restarted generator still
 * holds is tried again until it lets go; `retry` is how.
 */
export function opfsStaging(
  dir: OpfsDirectory,
  { exclusive, retry }: { exclusive: Exclusive; retry?: HeldRetry },
): StagingDirectory {
  return {
    async open(name) {
      const file = await dir.getFileHandle(name, { create: true });
      // `createSyncAccessHandle` is in workers only, and not in the DOM's types.
      const create: unknown = Reflect.get(file, 'createSyncAccessHandle');
      if (typeof create !== 'function') throw new Error('no sync access handles here');
      const handle = await openHeld(async (): Promise<unknown> => {
        const made: unknown = await Reflect.apply(create, file, []);
        return made;
      }, retry);
      if (!isWriter(handle)) throw new Error('not a sync access handle');
      return handle;
    },
    has: (name) =>
      dir.getFileHandle(name).then(
        () => true,
        () => false,
      ),
    remove: (name) => dir.removeEntry(name),
    async rename(from, to) {
      const file = await dir.getFileHandle(from);
      // `move(directory, name)`: the form all three engines take. Not in the DOM's types.
      const move: unknown = Reflect.get(file, 'move');
      if (typeof move !== 'function') throw new Error('this browser cannot rename a stored file');
      await Reflect.apply(move, file, [dir, to]);
    },
    exclusive,
  };
}
