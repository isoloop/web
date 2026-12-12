// OPFS through sync access handles, which only a worker has: the engine's
// output store (decisions 11 and 30) and `file.keep`'s copies (decision 84).
// Used in the engine's isolate, and in the writer worker the main-thread
// engine writes its output through (decision 80).
import {
  createMemoryOutput,
  createOpfsOutput,
  type OutputDirectory,
  type OutputStore,
  type SyncHandle,
} from '../ts/output.ts';

/** Where the output files go in OPFS, apart from the bus's `isoloop/` (decision 29). */
export const OUTPUT_DIR = ['editor', 'output'] as const;

/** The name of a file's output in {@link OUTPUT_DIR}. */
export const outputFileName = (id: string): string => `${encodeURIComponent(id)}.ndjson`;

/** The OPFS directory at `path`, or undefined where a sync access handle can't be had. */
export async function syncDirectoryAt(
  path: readonly string[],
): Promise<FileSystemDirectoryHandle | undefined> {
  const syncHandles =
    typeof FileSystemFileHandle !== 'undefined' &&
    'createSyncAccessHandle' in FileSystemFileHandle.prototype;
  if (!syncHandles || typeof navigator === 'undefined' || !navigator.storage?.getDirectory)
    return undefined;
  try {
    let dir = await navigator.storage.getDirectory();
    for (const name of path)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one level at a time
      dir = await dir.getDirectoryHandle(name, { create: true });
    return dir;
  } catch {
    // No OPFS, as in WebKit's temporary sessions (decision 28): output stays in memory.
    return undefined;
  }
}

const isSyncHandle = (value: unknown): value is SyncHandle =>
  typeof value === 'object' &&
  value !== null &&
  ['read', 'write', 'truncate', 'flush', 'close'].every(
    (call) => typeof Reflect.get(value, call) === 'function',
  );

/** An OPFS directory as the output store uses it: `createSyncAccessHandle` is in workers only, and not in the DOM's types. */
export function syncDirectory(dir: FileSystemDirectoryHandle): OutputDirectory {
  return {
    async getFileHandle(name, options) {
      const file = await dir.getFileHandle(name, options);
      return {
        async createSyncAccessHandle() {
          const create: unknown = Reflect.get(file, 'createSyncAccessHandle');
          if (typeof create !== 'function') throw new Error('no sync access handles here');
          const handle: unknown = await Reflect.apply(create, file, []);
          if (!isSyncHandle(handle)) throw new Error('not a sync access handle');
          return handle;
        },
      };
    },
    removeEntry: (name) => dir.removeEntry(name),
  };
}

/**
 * Opens a file's output in OPFS's {@link OUTPUT_DIR} where this context has
 * sync access handles, and in memory elsewhere (decision 28).
 */
export function opfsOrMemoryOutput(): (id: string) => Promise<OutputStore> {
  const dir = syncDirectoryAt(OUTPUT_DIR);
  return async (id) => {
    const found = await dir;
    if (!found) return createMemoryOutput();
    return createOpfsOutput(syncDirectory(found), outputFileName(id));
  };
}
