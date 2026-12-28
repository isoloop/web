// The files the comparison opens: the page's own seeded logs
// (`editor-generator`), written to disk once per size, since only the Isoloop
// build can generate them and all three builds must read the same bytes.
import { createReadStream, existsSync, mkdirSync, renameSync, statfsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { bytesOf } from 'editor-generator';
import { logChunks } from '../../generator/src/logs.ts';

/** The seed of every file: the same bytes on every machine. */
export const SEED = 1;

/** The file of `mib` MiB in `dir`, written on first use. */
export async function logFile(dir: string, mib: number): Promise<string> {
  const path = join(dir, `logs-${mib}mib-seed${SEED}.ndjson`);
  if (existsSync(path)) return path;
  mkdirSync(dir, { recursive: true });
  // Written under another name, so a run stopped halfway leaves no short file.
  const part = `${path}.part`;
  const file = await open(part, 'w');
  try {
    for (const chunk of logChunks(SEED, bytesOf(mib)))
      // oxlint-disable-next-line no-await-in-loop -- one chunk after another
      await file.write(chunk);
  } finally {
    await file.close();
  }
  renameSync(part, path);
  return path;
}

/** Reads the whole file, so every build opens it from the disk cache. */
export async function warm(path: string): Promise<void> {
  for await (const chunk of createReadStream(path, { highWaterMark: 2 ** 22 })) void chunk;
}

/** Filesystems that aren't a disk: a profile there would measure memory, or a container's layers. */
const NOT_A_DISK: Readonly<Record<number, string>> = {
  0x0102_1994: 'tmpfs',
  0x8584_58f6: 'ramfs',
  0x794c_7630: 'overlay',
};

/** Why browser profiles can't go in a folder on the filesystem of this type, or undefined. */
export const notADisk = (type: number): string | undefined => NOT_A_DISK[type];

/** Throws unless `dir` is on a disk. */
export function requireDisk(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const kind = notADisk(statfsSync(dir).type);
  if (kind)
    throw new Error(`the browser profiles need a disk, and their folder is on ${kind}: --profiles`);
}
