// What the shell asks the generator for, and how the generator writes it
// (decisions 5 and 28): to OPFS through a sync access handle, so 200 MiB never
// crosses the main thread, or to memory where OPFS is missing, capped at
// `MEMORY_MAX_BYTES` (60 MiB, decision 28's "60 MB").
import { MEMORY_MAX_BYTES, partFileName, STORED_DIR } from 'editor-contracts/values';
import { logChunks } from './logs.ts';

const MIB = 1024 * 1024;

/** The sizes the page offers, in MiB (decision 29: 1, 10, 60 and 200). */
export const SIZES_MIB = [1, 10, 60, 200] as const;

/** Where generated files go in OPFS, with kept ones: `STORED_DIR` from `editor-contracts`. */
export const FILES_DIR = STORED_DIR;

/** What the shell passes the generator isolate as its `config`. */
export type GenerateConfig = {
  /** The `file.opened` id, fresh for this open (`newFileId`). */
  id: string;
  /** The file's name, in OPFS and on `file.opened`. */
  name: string;
  seed: number;
  /** The most bytes the file may have; it stops at the last whole line that fits. */
  bytes: number;
};

/** The name a generated file gets: the same size and seed give the same name and the same bytes. */
export const generatedName = (mib: number, seed: number): string =>
  `logs-${mib}mib-seed${seed}.ndjson`;

/** The size in bytes of an offered size in MiB. */
export const bytesOf = (mib: number): number => mib * MIB;

/** Whether a file of `bytes` can be generated without OPFS: no more than the memory cap. */
export const fitsInMemory = (bytes: number): boolean => bytes <= MEMORY_MAX_BYTES;

const isConfig = (value: unknown): value is GenerateConfig =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'id') === 'string' &&
  typeof Reflect.get(value, 'name') === 'string' &&
  Number.isSafeInteger(Reflect.get(value, 'seed')) &&
  Number.isSafeInteger(Reflect.get(value, 'bytes')) &&
  Number(Reflect.get(value, 'bytes')) > 0;

/** `ctx.config` as a {@link GenerateConfig}, or a `TypeError` naming what's wrong. */
export function readConfig(value: unknown): GenerateConfig {
  if (!isConfig(value))
    throw new TypeError(
      'the generator needs { id, name, seed, bytes } as its config, bytes a positive integer',
    );
  if (value.name.includes('/')) throw new TypeError(`no "/" in a file name: "${value.name}"`);
  return value;
}

/** The part of `FileSystemSyncAccessHandle` the generator uses. */
export interface SyncWriter {
  write(buffer: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}

/** Where a generated file went: an OPFS path, or a `Blob` in memory. */
export type Generated = { size: number } & ({ path: string } | { file: Blob });

const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Writes the file through a sync access handle, a chunk at a time, giving the
 * worker's event loop a turn after each chunk: the kernel's heartbeat runs
 * there, and a worker that misses it for 10 s is killed as hung.
 * @returns The file's size.
 */
export async function writeTo(handle: SyncWriter, config: GenerateConfig): Promise<number> {
  let at = 0;
  try {
    // A file left by a generator that crashed starts again from nothing.
    handle.truncate(0);
    for (const chunk of logChunks(config.seed, config.bytes)) {
      handle.write(chunk, { at });
      at += chunk.length;
      // oxlint-disable-next-line no-await-in-loop -- one chunk at a time, on purpose
      await nextTask();
    }
    handle.flush();
  } finally {
    handle.close();
  }
  return at;
}

/** A directory the generator writes a file into under a part name, then renames. */
export interface StagingDirectory {
  /** A sync access handle on `name`, made when missing. */
  open(name: string): Promise<SyncWriter>;
  /** Whether `name` is there. */
  has(name: string): Promise<boolean>;
  remove(name: string): Promise<void>;
  /** Renames `from` to `to`. */
  rename(from: string, to: string): Promise<void>;
  /**
   * Runs `fn` while no other tab's generator runs one for the same `name`:
   * an exclusive Web Lock ({@link finishLock}), which the browser lets go
   * of when a killed worker is torn down.
   */
  exclusive<T>(name: string, fn: () => Promise<T>): Promise<T>;
}

/**
 * The lock a generator holds while it checks for its final name and renames
 * its part onto it. OPFS's `move` replaces a file that's there, so without
 * it two tabs finishing the same file could both find the name free, and the
 * second rename would replace the file the first tab has open.
 */
export const finishLock = (name: string): string => `editor-generate:${name}`;

/**
 * Writes the file under its part name (`partFileName`), then renames it to
 * `config.name` once it's whole, so a write cut short, by a crash or a tab
 * closing, never shows under the final name; the shell removes the part
 * later. A write that fails removes its part. When another tab finished the
 * same file meanwhile, that one is kept and the part goes: the same size and
 * seed give the same bytes, and the other tab may have it open. The check and
 * the rename run under {@link finishLock}, so no other tab's rename comes
 * between them.
 * @returns The file's size.
 */
export async function writeStaged(dir: StagingDirectory, config: GenerateConfig): Promise<number> {
  const part = partFileName(config.id, config.name);
  let size: number;
  try {
    size = await writeTo(await dir.open(part), config);
  } catch (e) {
    await dir.remove(part).catch(() => {});
    throw e;
  }
  await dir.exclusive(finishLock(config.name), async () => {
    if (await dir.has(config.name)) await dir.remove(part);
    else await dir.rename(part, config.name);
  });
  return size;
}

/**
 * Makes the file in memory, refused past the memory cap (decision 28), a
 * chunk at a time with a turn for the event loop after each, as
 * {@link writeTo} does: 60 MiB in one pass misses the heartbeat on a slow CPU.
 */
export async function inMemory(config: GenerateConfig): Promise<Generated> {
  if (!fitsInMemory(config.bytes))
    throw new RangeError(
      `${config.bytes} bytes is past the ${MEMORY_MAX_BYTES} bytes the editor keeps in memory without OPFS`,
    );
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (const chunk of logChunks(config.seed, config.bytes)) {
    chunks.push(chunk);
    // oxlint-disable-next-line no-await-in-loop -- one chunk at a time, on purpose
    await nextTask();
  }
  const file = new File(chunks, config.name, { type: 'application/x-ndjson' });
  return { size: file.size, file };
}

/** How {@link openHeld} retries. */
export type HeldRetry = {
  /** Most tries in all. Default 20. */
  tries?: number;
  /** The wait between two tries. Default 250 ms, so about 5 s in all. */
  waitMs?: number;
};

/**
 * Whether opening a sync access handle failed because another one holds the
 * file: `NoModificationAllowedError` on Chromium and Firefox,
 * `InvalidStateError` on WebKit.
 */
export const isHeld = (e: unknown): boolean =>
  e instanceof DOMException &&
  (e.name === 'NoModificationAllowedError' || e.name === 'InvalidStateError');

/**
 * Opens a sync access handle with `open`, trying again while another one
 * holds the file: a worker the kernel killed mid-write lets its handle go
 * when the browser tears the worker down, which can lag the restart. Any
 * other error, or the last try's, is thrown.
 */
export async function openHeld<T>(
  open: () => Promise<T>,
  { tries = 20, waitMs = 250 }: HeldRetry = {},
): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one try at a time
      return await open();
    } catch (e) {
      if (!isHeld(e) || n >= tries) throw e;
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- waits between tries
    await new Promise((resolve) => {
      setTimeout(resolve, waitMs);
    });
  }
}
