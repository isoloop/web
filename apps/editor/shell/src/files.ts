// Opening files (decisions 5, 9 and 77): a dropped or picked `File`, a
// stored file in OPFS, or a generated one. Every open publishes a fresh
// `file.opened` id, and the tab holds that id's lock (src/locks.ts) until the
// next open, so a sweep in any tab knows which output is still in use.
import type { IsolateManifest, KernelEvents } from '@isoloop/host';
import { fileKeep, fileOpened, keptFileName, STORED_DIR, type KeepReply } from 'editor-contracts';
import type { KernelBus } from 'editor-contracts/bus';
import { bytesOf, FILES_DIR, generatedName, type GenerateConfig } from 'editor-generator';
import { fileLock, type Locks } from './locks.ts';
import { fileOpener, type Current, type Files, type OpenedFile } from './open-file.ts';
import { GENERATOR_ID } from './threads.ts';

export { GONE, type Current, type Files, type OpenedFile } from './open-file.ts';

/** What opening files needs of the kernel. */
export type FilesKernel = Pick<KernelBus, 'publish' | 'subscribe'> & {
  request(
    topic: typeof fileKeep,
    value: { id: string },
    options: { timeoutMs: number; signal: AbortSignal },
  ): Promise<KeepReply>;
  spawn(manifest: IsolateManifest): { stop(): Promise<void> };
  on<E extends 'isolate:crash' | 'isolate:failed'>(
    event: E,
    fn: (e: KernelEvents[E]) => void,
  ): () => void;
};

const MIB = 1024 * 1024;

/**
 * How long the page waits for `file.keep`: the bus's default 30 s, plus
 * 250 ms a MiB for the copy, so 80 s for 200 MiB. An engine that hangs
 * meanwhile misses its heartbeat and crashes, which ends the wait sooner.
 */
export const keepTimeoutMs = (bytes: number): number => 30_000 + Math.ceil(bytes / MIB) * 250;

/** The generator's grants: it publishes the file it made, and reads nothing. */
export const GENERATOR_GRANTS = { publish: ['file.opened.v1'], subscribe: [] };

export interface FilesOptions {
  kernel: FilesKernel;
  locks: Locks;
  /** The generator isolate's URL (`editor-generator/isolate?isolate`). */
  generatorSrc: string;
  /** A fresh `file.opened` id: `newFileId` from `editor-contracts`. */
  newId: () => string;
  /** Hears each open, once it's published. */
  onOpen?: (current: Current) => void;
  /** The engine isolate's id, whose crash ends a keep. Default `'engine'` (src/parts.ts). */
  engineId?: string;
  /**
   * Whether the stored file at `path` is still there. Asked once its lock is
   * held, so "clear stored files" in another tab can't remove it after the
   * answer. Default: always there.
   */
  isStored?: (path: string) => Promise<boolean>;
}

/** What the page says when the engine never answered a keep. */
export const NO_ANSWER = 'The engine didn’t answer, so the file wasn’t kept. Try again.';

/** Whether `e` is a `BusError` with one of `codes`. */
const busCode = (e: unknown, codes: readonly string[]): boolean =>
  e instanceof Error && codes.includes(String(Reflect.get(e, 'code')));

export function createFiles({
  kernel,
  locks,
  generatorSrc,
  newId,
  onOpen,
  engineId = 'engine',
  isStored = async () => true,
}: FilesOptions): Files {
  const o = fileOpener({ locks, isStored, ...(onOpen && { onOpen }) });
  const { take, opened } = o;
  let generators = 0;

  const publish = (value: OpenedFile): Promise<void> =>
    o.publish(value, (v) => kernel.publish(fileOpened, v));

  return {
    async keep() {
      const open = o.now;
      if (!open) return undefined;
      // The kept file's name is known before the copy: its lock is held from
      // now on, so "clear stored files" in another tab can't remove it
      // between the engine's rename and this tab hearing of it.
      const expected = [...STORED_DIR, keptFileName(open.id, open.name)].join('/');
      let file = await locks.hold(fileLock(expected), 'shared');
      let kept = false;
      const crashed = new AbortController();
      const offs = (['isolate:crash', 'isolate:failed'] as const).map((event) =>
        kernel.on(event, (e) => {
          if (e.id === engineId) crashed.abort();
        }),
      );
      try {
        let reply: KeepReply;
        try {
          reply = await kernel.request(
            fileKeep,
            { id: open.id },
            { timeoutMs: keepTimeoutMs(open.size), signal: crashed.signal },
          );
        } catch (e) {
          if (crashed.signal.aborted)
            throw new Error('The engine stopped while it kept the file. Try again.', { cause: e });
          if (busCode(e, ['timeout', 'no_responder'])) throw new Error(NO_ANSWER, { cause: e });
          throw e;
        } finally {
          for (const off of offs) off();
        }
        // Another open came meanwhile: that file's state is its own.
        if (!('path' in reply) || o.now !== open) return reply;
        if (reply.path !== expected) {
          const other = await locks.hold(fileLock(reply.path), 'shared');
          file();
          file = other;
          // Another open came while the lock was taken: that file's state is its own.
          if (o.now !== open) return reply;
        }
        // Added to this open's locks: nothing is released.
        const mine = o.release;
        const held = file;
        o.release = () => {
          held();
          mine();
        };
        kept = true;
        o.now = { ...open, stored: true };
        onOpen?.(o.now);
        return reply;
      } finally {
        if (!kept) file();
      }
    },
    openFile: (file) => publish({ id: newId(), name: file.name, size: file.size, file }),
    openStored: ({ name, path, size }) => publish({ id: newId(), name, size, path }),
    async generate(mib, seed) {
      const id = newId();
      const name = generatedName(mib, seed);
      const config: GenerateConfig = { id, name, seed, bytes: bytesOf(mib) };
      // The id is held from before the generator publishes it, and so is the
      // file it will write, so "clear stored files" in another tab can't
      // remove the file between the generator's rename and this tab's open.
      const expected = [...FILES_DIR, name].join('/');
      const [mine, file] = await Promise.all([take(id), locks.hold(fileLock(expected), 'shared')]);
      generators += 1;
      const isolate = `${GENERATOR_ID}-${generators}`;
      let off: Array<() => void> = [];
      let kept = false;
      try {
        const record = await new Promise<OpenedFile>((resolve, reject) => {
          off = [
            kernel.subscribe(
              fileOpened,
              (r) => {
                if (r.value.id === id) resolve(r.value);
              },
              { from: 'earliest' },
            ),
            kernel.on('isolate:failed', (e) => {
              if (e.id === isolate) reject(new Error(e.message));
            }),
          ];
          try {
            const handle = kernel.spawn({
              id: isolate,
              src: generatorSrc,
              config,
              grants: GENERATOR_GRANTS,
            });
            off.push(() => void handle.stop());
          } catch (e) {
            reject(e instanceof Error ? e : new Error(String(e)));
          }
        });
        // The engine reads a stored file from its path: this tab holds it too.
        const path = 'path' in record ? record.path : undefined;
        let both = mine;
        if (path !== undefined) {
          const stored = path === expected ? file : await locks.hold(fileLock(path), 'shared');
          kept = path === expected;
          both = () => {
            stored();
            mine();
          };
        }
        opened({ id, name: record.name, size: record.size, stored: path !== undefined }, both);
      } catch (e) {
        mine();
        throw e;
      } finally {
        if (!kept) file();
        for (const stop of off) stop();
      }
    },
  };
}
