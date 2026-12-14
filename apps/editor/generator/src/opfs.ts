// Where the generator writes (src/generator.ts): its OPFS directory as a
// `StagingDirectory`, with sync access handles opened through `openHeld`,
// renames with `move`, and the finish lock taken with Web Locks; or memory
// where OPFS is missing. Apart from the isolate so its tests can run it on a
// fake directory.
import {
  FILES_DIR,
  inMemory,
  openHeld,
  writeStaged,
  type Generated,
  type GenerateConfig,
  type HeldRetry,
  type StagingDirectory,
  type SyncWriter,
} from './generator.ts';

/** The part of `FileSystemDirectoryHandle` used here. */
export interface OpfsDirectory {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<object>;
  removeEntry(name: string): Promise<void>;
}

/** Runs `fn` holding the lock `name` alone: `navigator.locks.request` in exclusive mode. */
export type Exclusive = <T>(name: string, fn: () => Promise<T>) => Promise<T>;

/** The part of `LockManager` used here: `request` with options. */
export interface LockRequest {
  request<T>(name: string, options: { mode: 'exclusive' }, fn: () => Promise<T>): Promise<T>;
}

/**
 * {@link Exclusive} on Web Locks: every tab's generator asks the same
 * `LockManager`, and the browser lets go of a killed worker's lock.
 */
export const webLocksExclusive =
  (locks: LockRequest = navigator.locks): Exclusive =>
  (name, fn) =>
    locks.request(name, { mode: 'exclusive' }, fn);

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
  { exclusive, retry }: { exclusive: Exclusive; retry?: HeldRetry | undefined },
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

/**
 * Makes the file: in `dir`, staged under its part name ({@link writeStaged})
 * with the finish lock taken by `exclusive`, or in memory when there's no
 * OPFS directory (decision 28).
 */
export async function generateIn(
  dir: OpfsDirectory | undefined,
  config: GenerateConfig,
  {
    exclusive = webLocksExclusive(),
    retry,
  }: { exclusive?: Exclusive; retry?: HeldRetry | undefined } = {},
): Promise<Generated> {
  if (!dir) return inMemory(config);
  const size = await writeStaged(opfsStaging(dir, { exclusive, retry }), config);
  return { size, path: [...FILES_DIR, config.name].join('/') };
}
