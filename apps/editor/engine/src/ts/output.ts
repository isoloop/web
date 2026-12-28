// Where the output of a plan without an aggregate goes (decisions 11 and 28):
// a file in OPFS, written through a sync access handle opened only while it
// reads or writes (decision 30), or memory where OPFS is missing, capped at
// `MEMORY_MAX_BYTES` from `editor-contracts`: 60 MiB of UTF-8, decision 28's
// "60 MB". An aggregate's groups stay in the engine's memory.

import { MEMORY_MAX_BYTES } from 'editor-contracts';
import { LineIndex } from './line-index.ts';
import { pageOfBytes, pageOfStrings, type Lines } from './pages.ts';

/** The output lines of the current plan, appended in order. */
export interface OutputStore {
  /** Lines kept. 0 once `full`. */
  readonly total: number;
  /** Past its cap: what it held is dropped and appends are ignored until `clear`. */
  readonly full: boolean;
  append(lines: readonly string[]): Promise<void>;
  page(from: number, count: number): Promise<Lines>;
  /** Empties it for a new plan or file. */
  clear(): Promise<void>;
  /** Lets go of what it holds, the OPFS file included. */
  close(): Promise<void>;
}

/** A string's length in UTF-8 bytes, without encoding it. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/** Output in memory, up to `maxBytes` of UTF-8 (a `\n` a line counted), then `full`. */
export function createMemoryOutput(maxBytes = MEMORY_MAX_BYTES): OutputStore {
  let lines: string[] = [];
  let bytes = 0;
  let full = false;
  return {
    get total() {
      return lines.length;
    },
    get full() {
      return full;
    },
    async append(more) {
      if (full) return;
      for (const line of more) {
        bytes += utf8Length(line) + 1;
        if (bytes > maxBytes) {
          full = true;
          lines = [];
          return;
        }
        lines.push(line);
      }
    },
    async page(from, count) {
      return pageOfStrings(from, count, lines.length, (index) => lines[index] ?? '');
    },
    async clear() {
      lines = [];
      bytes = 0;
      full = false;
    },
    async close() {
      lines = [];
      bytes = 0;
      full = false;
    },
  };
}

/** The part of `FileSystemSyncAccessHandle` the store uses. */
export interface SyncHandle {
  read(buffer: Uint8Array, options: { at: number }): number;
  write(buffer: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}

/**
 * Writes all of `bytes` at `at`, or throws `QuotaExceededError`. Chromium
 * and WebKit throw when storage runs out; Firefox writes what fits and
 * returns the shorter count, 0 once full, so a short write is the same
 * error here (decision 78).
 */
export function writeAll(handle: SyncHandle, bytes: Uint8Array, at: number): void {
  const wrote = handle.write(bytes, { at });
  if (wrote < bytes.length)
    throw new DOMException(
      `wrote ${wrote} of ${bytes.length} bytes: storage is full`,
      'QuotaExceededError',
    );
}

/** The part of `FileSystemFileHandle` the store uses: a sync access handle, in a worker only. */
export interface SyncFile {
  createSyncAccessHandle(): Promise<SyncHandle>;
}

/**
 * Whether opening a sync access handle on a file, or removing the file,
 * failed because another handle holds it (decision 30):
 * `NoModificationAllowedError`, but `InvalidStateError` for a handle WebKit
 * can't open.
 */
export const isOpenElsewhere = (e: unknown): boolean =>
  e instanceof DOMException &&
  (e.name === 'NoModificationAllowedError' || e.name === 'InvalidStateError');

/**
 * What a store's calls fail with once what keeps its output is gone for good,
 * as when the writer worker died: trying again can't help, and only opening
 * a file again starts over.
 */
export class OutputLostError extends Error {
  override readonly name = 'OutputLostError';
}

/** How long {@link openHeld} waits between tries for a file another handle still holds. */
export const HELD_RETRY_MS = 250;
/** How many tries {@link openHeld} makes, so about 5 s in all. */
export const HELD_TRIES = 20;

/**
 * A sync access handle on `file`, trying again for about 5 s while another
 * one holds it. A worker killed with a handle open, or with an open still in
 * flight, lets go of the file only when the browser tears it down, which can
 * come after the restarted worker's first open: on Chromium, a kill while
 * an open was in flight (the engine's Block control, then Crash) kept the
 * file held for about 1.7 s after that first open (isoloop/web#462).
 * Firefox and WebKit let go before it.
 */
export async function openHeld(file: SyncFile): Promise<SyncHandle> {
  for (let tries = 1; ; tries++) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one try at a time
      return await file.createSyncAccessHandle();
    } catch (e) {
      if (!isOpenElsewhere(e) || tries >= HELD_TRIES) throw e;
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- waits between tries
    await new Promise((resolve) => {
      setTimeout(resolve, HELD_RETRY_MS);
    });
  }
}

/** The part of `FileSystemDirectoryHandle` the store uses. */
export interface OutputDirectory {
  getFileHandle(name: string, options: { create: boolean }): Promise<SyncFile>;
  removeEntry(name: string): Promise<void>;
}

/**
 * Output in the OPFS file `name` of `dir`. The sync access handle is opened
 * for each append or page and closed after it, so another tab can open the
 * file between two (decision 30). The first open waits for a hold to end
 * ({@link openHeld}): a crashed engine's worker may still hold the file. A
 * hold that outlasts the wait, or one on a later open, is another tab's,
 * and the error goes to the caller.
 */
export async function createOpfsOutput(dir: OutputDirectory, name: string): Promise<OutputStore> {
  const file = await dir.getFileHandle(name, { create: true });
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const index = new LineIndex();
  let size = 0;

  const withHandle = async <T>(use: (handle: SyncHandle) => T): Promise<T> => {
    const handle = await file.createSyncAccessHandle();
    try {
      return use(handle);
    } finally {
      handle.close();
    }
  };

  // A file left by an engine that crashed starts empty.
  const first = await openHeld(file);
  try {
    first.truncate(0);
  } finally {
    first.close();
  }

  return {
    get total() {
      return index.length;
    },
    full: false,
    async append(more) {
      if (more.length === 0) return;
      const parts = more.map((line) => encoder.encode(`${line}\n`));
      const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      const ends: number[] = [];
      let at = 0;
      for (const part of parts) {
        bytes.set(part, at);
        at += part.length;
        ends.push(size + at);
      }
      // The index takes the lines only once they're written.
      await withHandle((handle) => {
        writeAll(handle, bytes, size);
        handle.flush();
      });
      for (const end of ends) index.push(end);
      size += bytes.length;
    },
    async page(from, count) {
      if (from >= index.length) return { lines: [], cut: [] };
      const handle = await file.createSyncAccessHandle();
      try {
        return await pageOfBytes(
          {
            read: async (start, end) => {
              const buffer = new Uint8Array(end - start);
              const read = handle.read(buffer, { at: start });
              return buffer.subarray(0, read);
            },
            start: (line) => index.start(line),
            end: (line) => index.end(line),
            decode: (bytes) =>
              decoder.decode(bytes.at(-1) === 0x0a ? bytes.subarray(0, -1) : bytes),
          },
          from,
          count,
          index.length,
        );
      } finally {
        handle.close();
      }
    },
    async clear() {
      index.clear();
      size = 0;
      await withHandle((handle) => handle.truncate(0));
    },
    async close() {
      index.clear();
      size = 0;
      // Removing the file only tidies up: another tab may hold it, and the
      // next file must open all the same. Files left here are removed later.
      await dir.removeEntry(name).catch((e: unknown) => {
        const expected =
          e instanceof DOMException &&
          ['NoModificationAllowedError', 'InvalidStateError', 'NotFoundError'].includes(e.name);
        if (!expected) console.warn(`The output file ${name} was not removed:`, e);
      });
    },
  };
}
