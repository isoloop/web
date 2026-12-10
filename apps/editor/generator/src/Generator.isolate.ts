// The generator, a headless isolate the shell spawns once per file (decision
// 5): it writes seeded NDJSON logs to OPFS in its worker, or to memory where
// OPFS is missing (decision 28), then publishes the file on `file.opened`,
// with `path` or with `file`. The shell passes what to make as `config`
// (`GenerateConfig`) and stops the isolate once the file is published. A
// failure throws, so the kernel restarts it and, after its retries, marks it
// `failed`, which the shell shows.
import { defineIsolate } from '@isoloop/runtime';
import { fileOpened } from 'editor-contracts';
import {
  FILES_DIR,
  inMemory,
  openHeld,
  readConfig,
  writeStaged,
  type Generated,
  type GenerateConfig,
  type StagingDirectory,
  type SyncWriter,
} from './generator.ts';

const isWriter = (value: unknown): value is SyncWriter =>
  typeof value === 'object' &&
  value !== null &&
  ['write', 'truncate', 'flush', 'close'].every(
    (call) => typeof Reflect.get(value, call) === 'function',
  );

/** The OPFS directory for files, or undefined where a sync access handle can't be had. */
async function filesDirectory(): Promise<FileSystemDirectoryHandle | undefined> {
  const syncHandles =
    typeof FileSystemFileHandle !== 'undefined' &&
    'createSyncAccessHandle' in FileSystemFileHandle.prototype;
  if (!syncHandles || !navigator.storage?.getDirectory) return undefined;
  try {
    let dir = await navigator.storage.getDirectory();
    for (const name of FILES_DIR)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one level at a time
      dir = await dir.getDirectoryHandle(name, { create: true });
    return dir;
  } catch {
    // No OPFS, as in WebKit's temporary sessions (decision 28).
    return undefined;
  }
}

/** An OPFS directory as a {@link StagingDirectory}. */
function staging(dir: FileSystemDirectoryHandle): StagingDirectory {
  return {
    async open(name) {
      const file = await dir.getFileHandle(name, { create: true });
      // `createSyncAccessHandle` is in workers only, and not in the DOM's types.
      const create: unknown = Reflect.get(file, 'createSyncAccessHandle');
      if (typeof create !== 'function') throw new Error('no sync access handles here');
      const handle = await openHeld(async (): Promise<unknown> => {
        const made: unknown = await Reflect.apply(create, file, []);
        return made;
      });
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
  };
}

async function generate(config: GenerateConfig): Promise<Generated> {
  const dir = await filesDirectory();
  if (!dir) return inMemory(config);
  const size = await writeStaged(staging(dir), config);
  return { size, path: [...FILES_DIR, config.name].join('/') };
}

export default defineIsolate({
  async start(ctx) {
    const config = readConfig(ctx.config);
    const made = await generate(config);
    const where = 'path' in made ? { path: made.path } : { file: made.file };
    await ctx.bus.publish(fileOpened, {
      id: config.id,
      name: config.name,
      size: made.size,
      ...where,
    });
  },
});
