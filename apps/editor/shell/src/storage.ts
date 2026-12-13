// The editor's files on the device (decisions 9, 28, 29 and 77), from the
// page: the stored files the generator and "keep for later" write to
// `editor/files/`, the engine's output in `editor/output/`, the space left,
// and clearing them. Everything stays inside `editor/`, apart from the bus's
// `isoloop/`.
//
// Which files are in use is told by Web Locks, which a tab holds while it
// has a file open and the browser lets go of when the tab closes or crashes
// (src/locks.ts). Sync access handles can't tell: the engine opens one only
// while it reads or writes (decision 30).
import { keptFileOf, partFileName, partFileOf } from 'editor-contracts/values';
import { FILES_DIR } from 'editor-generator';
import { fileLock, openLock, type Locks } from './locks.ts';

/** Where the engine writes its output (apps/editor/engine/src/remote/start.ts). */
export const OUTPUT_DIR = ['editor', 'output'] as const;

/** The part of `FileSystemDirectoryHandle` used here. */
export interface Directory {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<Directory>;
  getFileHandle(name: string): Promise<{ getFile(): Promise<File> }>;
  removeEntry(name: string): Promise<void>;
  /** The names of the files in it, directories left out. */
  fileNames(): Promise<string[]>;
}

/**
 * A file in `editor/files/`, as the page lists it: a kept file by its own
 * name, as it was opened (decision 84), a generated one by its file name.
 */
export type Stored = { name: string; path: string; size: number };

/** The OPFS root as a {@link Directory}, or undefined where the page has no OPFS (decision 28). */
export async function opfsRoot(): Promise<Directory | undefined> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return undefined;
  try {
    const root = await navigator.storage.getDirectory();
    const wrapped = wrap(root);
    // A temporary session may give the root and refuse what's under it.
    await wrapped.getDirectoryHandle('editor', { create: true });
    return wrapped;
  } catch {
    return undefined;
  }
}

const isHandles = (value: unknown): value is AsyncIterable<FileSystemHandle> =>
  typeof value === 'object' && value !== null && Symbol.asyncIterator in value;

function wrap(dir: FileSystemDirectoryHandle): Directory {
  return {
    getDirectoryHandle: async (name, options) => wrap(await dir.getDirectoryHandle(name, options)),
    getFileHandle: (name) => dir.getFileHandle(name),
    removeEntry: (name) => dir.removeEntry(name),
    async fileNames() {
      const names: string[] = [];
      // `values()` is in every engine with OPFS; the DOM's types lack it.
      const values: unknown = Reflect.get(dir, 'values');
      if (typeof values !== 'function') return names;
      const entries: unknown = Reflect.apply(values, dir, []);
      if (!isHandles(entries)) return names;
      for await (const entry of entries) if (entry.kind === 'file') names.push(entry.name);
      return names.toSorted();
    },
  };
}

/** `root`'s directory at `path`, made when missing. */
async function dirAt(root: Directory, path: readonly string[]): Promise<Directory> {
  let dir = root;
  // oxlint-disable-next-line eslint/no-await-in-loop -- one level at a time
  for (const name of path) dir = await dir.getDirectoryHandle(name, { create: true });
  return dir;
}

/** The files in `editor/files/`, by name. */
export async function listStored(root: Directory): Promise<Stored[]> {
  const dir = await dirAt(root, FILES_DIR);
  // A part is a file still being written, or one a closed tab left: never listed.
  const names = (await dir.fileNames()).filter((name) => partFileOf(name) === undefined);
  const files = await Promise.all(
    names.map(async (name) => {
      try {
        const file = await (await dir.getFileHandle(name)).getFile();
        return {
          name: keptFileOf(name)?.name ?? name,
          path: [...FILES_DIR, name].join('/'),
          size: file.size,
        };
      } catch {
        // Removed meanwhile.
        return undefined;
      }
    }),
  );
  return files.filter((f) => f !== undefined);
}

/** Whether the file at `path` (`editor/files/<name>`) is in OPFS now. */
export async function isStoredAt(root: Directory, path: string): Promise<boolean> {
  const parts = path.split('/');
  const name = parts.pop();
  if (!name) return false;
  try {
    let dir = root;
    // oxlint-disable-next-line eslint/no-await-in-loop -- one level at a time
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

/** The `file.opened` id an output file belongs to, or undefined for a name the engine doesn't write. */
export function outputId(name: string): string | undefined {
  if (!name.endsWith('.ndjson')) return undefined;
  try {
    return decodeURIComponent(name.slice(0, -'.ndjson'.length)) || undefined;
  } catch {
    return undefined;
  }
}

/** How a sweep tries a file a sync access handle holds. */
export type HeldTries = {
  /** Most tries in all. Default 1: a held file stays for the next sweep. */
  tries?: number;
  /** The wait between two tries. Default 250 ms. */
  retryMs?: number;
};

/**
 * Removes `name` from `dir` when the lock `lock` is free, holding it
 * meanwhile; says whether it did. A file a sync access handle holds is tried
 * again, `tries` times in all.
 */
async function removeIfFree(
  locks: Locks,
  lock: string,
  dir: Directory,
  name: string,
  { tries = 1, retryMs = 250 }: HeldTries = {},
): Promise<boolean> {
  return locks.ifFree(lock, async () => {
    for (let n = 1; ; n++) {
      try {
        // oxlint-disable-next-line eslint/no-await-in-loop -- one try at a time
        await dir.removeEntry(name);
        return true;
      } catch (e) {
        // Gone already, or held by a sync access handle right now.
        if (e instanceof DOMException && e.name === 'NotFoundError') return false;
        if (n >= tries) return false;
      }
      // oxlint-disable-next-line eslint/no-await-in-loop -- waits between tries
      await new Promise((resolve) => {
        setTimeout(resolve, retryMs);
      });
    }
  });
}

/**
 * Removes the output files of tabs that have closed or crashed (decision
 * 77): every file in `editor/output/` whose id no tab holds open. Output of
 * a tab still open, this one included, stays, so a restarted engine resumes
 * on it (decision 27).
 * @returns How many files it removed.
 */
export async function sweepOutputs(root: Directory, locks: Locks): Promise<number> {
  const dir = await dirAt(root, OUTPUT_DIR);
  let removed = 0;
  for (const name of await dir.fileNames()) {
    const id = outputId(name);
    if (id === undefined) continue;
    // oxlint-disable-next-line eslint/no-await-in-loop -- one lock at a time
    if (await removeIfFree(locks, openLock(id), dir, name)) removed += 1;
  }
  return removed;
}

/**
 * Removes the files in `editor/files/` left part-written by tabs that have
 * closed or crashed mid-write (`partFileName`): those whose open no tab holds.
 * A part a tab is still writing stays. So does one a sync access handle
 * holds, unless `held` says to try it again: after a failed generation, the
 * killed worker lets go of its part when the browser tears it down, which
 * can lag the failure.
 * @returns How many files it removed.
 */
export async function sweepParts(
  root: Directory,
  locks: Locks,
  held: HeldTries = {},
): Promise<number> {
  const dir = await dirAt(root, FILES_DIR);
  let removed = 0;
  for (const name of await dir.fileNames()) {
    const part = partFileOf(name);
    if (part === undefined) continue;
    // oxlint-disable-next-line eslint/no-await-in-loop -- one lock at a time
    if (await removeIfFree(locks, openLock(part.id), dir, name, held)) removed += 1;
  }
  return removed;
}

/**
 * After a keep failed, removes what it copied of the open file `id`: this
 * tab holds that open, so no sweep would. A worker the kernel killed
 * mid-copy may hold the file for a moment yet, so it tries for a few
 * seconds, `retryMs` apart.
 * @returns Whether a part was removed.
 */
export async function removeKeepPart(
  root: Directory,
  open: { id: string; name: string },
  retryMs = 250,
): Promise<boolean> {
  const dir = await dirAt(root, FILES_DIR);
  const part = partFileName(open.id, open.name);
  for (let tries = 1; ; tries++) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one try at a time
      await dir.removeEntry(part);
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotFoundError') return false;
      if (tries >= 20) throw e;
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- waits between tries
    await new Promise((resolve) => {
      setTimeout(resolve, retryMs);
    });
  }
}

/** At a tab's start: removes what closed or crashed tabs left, output and part-written files. */
export async function sweepLeftovers(root: Directory, locks: Locks): Promise<number> {
  return (await sweepOutputs(root, locks)) + (await sweepParts(root, locks));
}

/** What "clear stored files" left: files a tab still has open. */
export type Cleared = { removed: number; inUse: string[] };

/**
 * "Clear stored files" (decision 29): empties `editor/files/` and the output
 * no open tab uses. A stored file open in a tab, this one included, stays,
 * since the engine reads it from there.
 */
export async function clearStored(root: Directory, locks: Locks): Promise<Cleared> {
  const dir = await dirAt(root, FILES_DIR);
  let removed = 0;
  const inUse: string[] = [];
  for (const name of await dir.fileNames()) {
    // Parts go by their open's lock, below.
    if (partFileOf(name) !== undefined) continue;
    const path = [...FILES_DIR, name].join('/');
    // oxlint-disable-next-line eslint/no-await-in-loop -- one lock at a time
    if (await removeIfFree(locks, fileLock(path), dir, name)) removed += 1;
    else inUse.push(keptFileOf(name)?.name ?? name);
  }
  removed += await sweepLeftovers(root, locks);
  return { removed, inUse };
}

/** What `navigator.storage.estimate()` gives. */
export type Estimate = { quota?: number; usage?: number };

const MIB = 1024 * 1024;
const inMib = (bytes: number): string => `${(bytes / MIB).toFixed(bytes < 10 * MIB ? 1 : 0)} MiB`;

/**
 * Whether `bytes` more fit in the browser's quota for the page (decision
 * 29): `undefined` when they do or the browser doesn't say, otherwise the
 * message the page shows.
 */
export function spaceMessage(bytes: number, estimate: Estimate): string | undefined {
  if (estimate.quota === undefined || estimate.usage === undefined) return undefined;
  const free = Math.max(0, estimate.quota - estimate.usage);
  if (bytes <= free) return undefined;
  return `Not enough storage: this needs ${inMib(bytes)}, and the browser gives the page ${inMib(free)} more. Clear stored files, or pick a smaller size.`;
}

/** Checks the space for `bytes` with `navigator.storage.estimate()`. */
export async function checkSpace(bytes: number): Promise<string | undefined> {
  if (!navigator.storage?.estimate) return undefined;
  return spaceMessage(bytes, await navigator.storage.estimate());
}
