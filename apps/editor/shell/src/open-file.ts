// Opening a file and holding its locks (decision 77), whatever takes the file
// to the engine: `file.opened` in the Isoloop build (src/files.ts), a call in
// the native builds. Every build on this origin shares OPFS, so a native tab
// holds the same locks as an Isoloop tab: otherwise another tab's sweep of
// closed tabs' output would remove the output the native engine writes.
// No topics here, so the native builds load no bus.
import type { KeepReply } from 'editor-contracts';
import { fileLock, openLock, type Locks } from './locks.ts';

/** What `file.opened` gets from the shell: the file's handle, or its path in OPFS. */
export type OpenedFile = { id: string; name: string; size: number } & (
  | { file: Blob }
  | { path: string }
);

/** The file the page has open, as the page shows it. */
export type Current = { id: string; name: string; size: number; stored: boolean };

/** What the page says when a stored file went before it could be opened. */
export const GONE = 'That file is no longer stored. Another tab may have cleared it.';

export interface Files {
  /** Opens a dropped or picked file: its handle goes to the engine, never its bytes. */
  openFile(file: File): Promise<void>;
  /** Opens a file stored in OPFS, by its path. */
  openStored(stored: { name: string; path: string; size: number }): Promise<void>;
  /**
   * Generates `mib` MiB of logs from `seed` in the generator isolate, which
   * publishes the file; resolves once it has, rejects when the generator failed.
   */
  generate(mib: number, seed: number): Promise<void>;
  /**
   * "Keep for later" (decision 84): asks the engine to copy the open file
   * into OPFS. Once it has, the tab holds the stored file too, and the open
   * file counts as stored. `undefined` when no file is open. Rejects at
   * once when the engine crashes meanwhile, since its answer is lost.
   */
  keep(): Promise<KeepReply | undefined>;
}

export interface OpenerOptions {
  locks: Locks;
  /**
   * Whether the stored file at `path` is still there. Asked once its lock is
   * held, so "clear stored files" in another tab can't remove it after the
   * answer. Default: always there.
   */
  isStored?: (path: string) => Promise<boolean>;
  /** Hears each open, once the engine has it. */
  onOpen?: (current: Current) => void;
}

const NOTHING = (): void => {};

/** The open file's locks, and the open itself. */
export interface Opener {
  /** Lets go of the open file's locks. */
  release: () => void;
  /** The file open now. */
  now: Current | undefined;
  /** Takes the locks for a new open: the id's, and the stored file's when there is one. */
  take: (id: string, path?: string) => Promise<() => void>;
  /** The new open has reached the engine: the last one's locks go. */
  opened: (current: Current, mine: () => void) => void;
  /** Takes the locks for `value`, sends it with `send`, then lets the last open's go. */
  publish: (value: OpenedFile, send: (value: OpenedFile) => Promise<void> | void) => Promise<void>;
}

export function fileOpener({ locks, isStored = async () => true, onOpen }: OpenerOptions): Opener {
  const o: Opener = {
    release: NOTHING,
    now: undefined,
    take: async (id, path) => {
      const held = await Promise.all([
        locks.hold(openLock(id), 'exclusive'),
        ...(path === undefined ? [] : [locks.hold(fileLock(path), 'shared')]),
      ]);
      const off = (): void => {
        for (const one of held) one();
      };
      // Held now, so no other tab's clear removes it from here on; it may have gone before.
      if (path !== undefined && !(await isStored(path).catch(() => false))) {
        off();
        throw new Error(GONE);
      }
      return off;
    },
    opened: (current, mine) => {
      const last = o.release;
      o.release = mine;
      last();
      o.now = current;
      onOpen?.(current);
    },
    publish: async (value, send) => {
      const path = 'path' in value ? value.path : undefined;
      const mine = await o.take(value.id, path);
      try {
        await send(value);
      } catch (e) {
        mine();
        throw e;
      }
      o.opened(
        { id: value.id, name: value.name, size: value.size, stored: path !== undefined },
        mine,
      );
    },
  };
  return o;
}

/** A call the native builds can't make: it needs the kernel. */
const unavailable = (what: string) => (): Promise<never> =>
  Promise.reject(new Error(`${what} needs the Isoloop build.`));

export interface NativeFilesOptions extends OpenerOptions {
  /** A fresh id for each open: `newFileId` from `editor-contracts/values`. */
  newId: () => string;
  /** Hands the file to the engine. */
  open: (file: OpenedFile) => void;
}

/**
 * Opening files in the native builds: a dropped or picked file, or a stored
 * one, straight to the engine, with the same locks as the Isoloop build.
 * The generator and "keep for later" need the kernel, so they refuse here
 * and the page doesn't offer them.
 */
export function createNativeFiles({ newId, open, ...options }: NativeFilesOptions): Files {
  const o = fileOpener(options);
  return {
    openFile: (file) => o.publish({ id: newId(), name: file.name, size: file.size, file }, open),
    openStored: ({ name, path, size }) => o.publish({ id: newId(), name, size, path }, open),
    generate: unavailable('Generating logs'),
    keep: unavailable('Keeping a file'),
  };
}
