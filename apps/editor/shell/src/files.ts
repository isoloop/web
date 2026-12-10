// Opening files (decisions 5, 9 and 77): a dropped or picked `File`, a
// stored file in OPFS, or a generated one. Every open publishes a fresh
// `file.opened` id, and the tab holds that id's lock (src/locks.ts) until the
// next open, so a sweep in any tab knows which output is still in use.
import type { IsolateManifest, KernelEvents } from '@isoloop/host';
import { fileKeep, fileOpened, type KeepReply } from 'editor-contracts';
import type { KernelBus } from 'editor-contracts/bus';
import { bytesOf, generatedName, type GenerateConfig } from 'editor-generator';
import { fileLock, openLock, type Locks } from './locks.ts';

/** What `file.opened` gets from the shell: the file's handle, or its path in OPFS. */
export type OpenedFile = { id: string; name: string; size: number } & (
  | { file: Blob }
  | { path: string }
);

/** The file the page has open, as the page shows it. */
export type Current = { id: string; name: string; size: number; stored: boolean };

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
}

export interface Files {
  /** Opens a dropped or picked file: its handle goes on `file.opened`, never its bytes. */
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

const NOTHING = (): void => {};

export function createFiles({
  kernel,
  locks,
  generatorSrc,
  newId,
  onOpen,
  engineId = 'engine',
}: FilesOptions): Files {
  /** Lets go of the open file's locks. */
  let release: () => void = NOTHING;
  let now: Current | undefined;
  let generators = 0;

  /** Takes the locks for a new open: the id's, and the stored file's when there is one. */
  const take = async (id: string, path?: string): Promise<() => void> => {
    const held = await Promise.all([
      locks.hold(openLock(id), 'exclusive'),
      ...(path === undefined ? [] : [locks.hold(fileLock(path), 'shared')]),
    ]);
    return () => {
      for (const off of held) off();
    };
  };

  /** The new open is on the bus: the last one's locks go. */
  const opened = (current: Current, mine: () => void): void => {
    const last = release;
    release = mine;
    last();
    now = current;
    onOpen?.(current);
  };

  const publish = async (value: OpenedFile): Promise<void> => {
    const path = 'path' in value ? value.path : undefined;
    const mine = await take(value.id, path);
    try {
      await kernel.publish(fileOpened, value);
    } catch (e) {
      mine();
      throw e;
    }
    opened({ id: value.id, name: value.name, size: value.size, stored: path !== undefined }, mine);
  };

  return {
    async keep() {
      const open = now;
      if (!open) return undefined;
      const crashed = new AbortController();
      const offs = (['isolate:crash', 'isolate:failed'] as const).map((event) =>
        kernel.on(event, (e) => {
          if (e.id === engineId) crashed.abort();
        }),
      );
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
        throw e;
      } finally {
        for (const off of offs) off();
      }
      // Another open came meanwhile: that file's state is its own.
      if ('path' in reply && now === open) {
        const file = await locks.hold(fileLock(reply.path), 'shared');
        // Another open came while the lock was taken: that file's state is its own.
        if (now !== open) {
          file();
          return reply;
        }
        // Added to this open's locks: nothing is released.
        const mine = release;
        release = () => {
          file();
          mine();
        };
        now = { ...open, stored: true };
        onOpen?.(now);
      }
      return reply;
    },
    openFile: (file) => publish({ id: newId(), name: file.name, size: file.size, file }),
    openStored: ({ name, path, size }) => publish({ id: newId(), name, size, path }),
    async generate(mib, seed) {
      const id = newId();
      const name = generatedName(mib, seed);
      const config: GenerateConfig = { id, name, seed, bytes: bytesOf(mib) };
      // The id is held from before the generator publishes it.
      const mine = await take(id);
      generators += 1;
      const isolate = `generator-${generators}`;
      let off: Array<() => void> = [];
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
        const both =
          path === undefined
            ? mine
            : await locks.hold(fileLock(path), 'shared').then((file) => () => {
                file();
                mine();
              });
        opened({ id, name: record.name, size: record.size, stored: path !== undefined }, both);
      } catch (e) {
        mine();
        throw e;
      } finally {
        for (const stop of off) stop();
      }
    },
  };
}
