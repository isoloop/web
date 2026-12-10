// What the shell asks the generator for, and how the generator writes it
// (decisions 5 and 28): to OPFS through a sync access handle, so 200 MiB never
// crosses the main thread, or to memory where OPFS is missing, capped at
// `MEMORY_MAX_BYTES` (60 MiB, decision 28's "60 MB").
import { MEMORY_MAX_BYTES } from 'editor-contracts';
import { logChunks } from './logs.ts';

const MIB = 1024 * 1024;

/** The sizes the page offers, in MiB (decision 29: 1, 10, 60 and 200). */
export const SIZES_MIB = [1, 10, 60, 200] as const;

/** Where generated and kept files go in OPFS: inside `editor/`, apart from the bus's `isoloop/` (decision 29). */
export const FILES_DIR = ['editor', 'files'] as const;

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

/** Writes the file through a sync access handle, a chunk at a time; returns its size. */
export function writeTo(handle: SyncWriter, config: GenerateConfig): number {
  let at = 0;
  try {
    // A file left by a generator that crashed starts again from nothing.
    handle.truncate(0);
    for (const chunk of logChunks(config.seed, config.bytes)) {
      handle.write(chunk, { at });
      at += chunk.length;
    }
    handle.flush();
  } finally {
    handle.close();
  }
  return at;
}

/** Makes the file in memory, refused past the memory cap (decision 28). */
export function inMemory(config: GenerateConfig): Generated {
  if (!fitsInMemory(config.bytes))
    throw new RangeError(
      `${config.bytes} bytes is past the ${MEMORY_MAX_BYTES} bytes the editor keeps in memory without OPFS`,
    );
  const chunks = [...logChunks(config.seed, config.bytes)];
  const file = new File(chunks, config.name, { type: 'application/x-ndjson' });
  return { size: file.size, file };
}
