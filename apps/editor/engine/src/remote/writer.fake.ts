// Test fakes for the writer worker: an OPFS directory in memory whose sync
// access handles can be refused or run out of room, and a port that joins
// `writerClient` to `serveWriter` in one thread, with structured clones on
// the way, as a worker's messages are.
import type { OutputDirectory, SyncHandle } from '../ts/output.ts';
import { serveWriter, type WriterAnswer, type WriterCall, type WriterPort } from './writer.ts';

export interface FakeDirectory extends OutputDirectory {
  /** Each file's bytes. */
  readonly files: Map<string, Uint8Array>;
  /** Throws this when a sync access handle is opened, as another tab's hold does (decision 30). */
  refuse: (() => Error) | undefined;
  /** Bytes a file may hold; a write past it writes what fits, as Firefox does. */
  room: number;
  /** Refuses removals with this, as another tab's hold does. */
  holdsRemove: (() => Error) | undefined;
  /** Refuses this many removals as held, then allows them, as a dead worker's handle that the browser lets go of late. */
  heldRemovals: number;
  /** The most sync access handles that were open at once. */
  readonly mostOpen: number;
}

const bytesOf = (files: Map<string, Uint8Array>, name: string): Uint8Array =>
  files.get(name) ?? new Uint8Array();

/** An OPFS directory in memory. */
export function fakeDirectory(): FakeDirectory {
  const files = new Map<string, Uint8Array>();
  let open = 0;
  let mostOpen = 0;
  const dir: FakeDirectory = {
    files,
    refuse: undefined,
    holdsRemove: undefined,
    heldRemovals: 0,
    room: Number.POSITIVE_INFINITY,
    get mostOpen() {
      return mostOpen;
    },
    async getFileHandle(name) {
      if (!files.has(name)) files.set(name, new Uint8Array());
      const bytes = (): Uint8Array => bytesOf(files, name);
      return {
        async createSyncAccessHandle(): Promise<SyncHandle> {
          if (dir.refuse) throw dir.refuse();
          open += 1;
          mostOpen = Math.max(mostOpen, open);
          // A turn, as opening a real handle takes one: overlapping calls would show.
          await new Promise((resolve) => setTimeout(resolve, 0));
          return {
            read(buffer, { at }) {
              const part = bytes().subarray(at, at + buffer.length);
              buffer.set(part);
              return part.length;
            },
            write(buffer, { at }) {
              const fits = Math.max(0, Math.min(buffer.length, dir.room - at));
              const next = new Uint8Array(Math.max(bytes().length, at + fits));
              next.set(bytes());
              next.set(buffer.subarray(0, fits), at);
              files.set(name, next);
              return fits;
            },
            truncate(size) {
              files.set(name, bytes().slice(0, size));
            },
            flush() {},
            close() {
              open -= 1;
            },
          };
        },
      };
    },
    async removeEntry(name) {
      if (dir.holdsRemove) throw dir.holdsRemove();
      if (dir.heldRemovals > 0) {
        dir.heldRemovals -= 1;
        throw new DOMException('still held', 'NoModificationAllowedError');
      }
      files.delete(name);
    },
  };
  return dir;
}

/**
 * A writer worker in this thread, serving `directory` (undefined: no OPFS).
 * With `loadFails`, it answers every call with `{ failed }`, as the shell's
 * worker file does when the engine remote doesn't load in it. With
 * `crashAfter`, it dies on the call after that many, as a crashed worker:
 * that call and the rest get no answer, and its `error` event fires.
 * `end` ends it with no event, as `close()` in the worker does: the lock it
 * holds is let go, and no call is answered from then on.
 */
export function fakeWriterPort(
  directory: OutputDirectory | undefined,
  { loadFails = false, crashAfter }: { loadFails?: boolean; crashAfter?: number } = {},
) {
  let calls = 0;
  let dead = false;
  const answers = new Set<(e: { data: WriterAnswer }) => void>();
  const errors = new Set<(e: { message?: string }) => void>();
  const unheard: WriterAnswer[] = [];
  let terminated = false;
  let letGo: (() => void) | undefined;
  const take = serveWriter(
    (answer) => {
      if (dead) return;
      const data = structuredClone(answer);
      // A test may make the port before the engine listens to it, and Node
      // grants a lock at once: a real worker is started by its listener.
      if (answers.size === 0) unheard.push(data);
      else for (const fn of answers) fn({ data });
    },
    {
      directory: async () => directory,
      // A real Web Lock, which the browser lets go of when a worker ends.
      hold: (name, held) =>
        void navigator.locks.request(name, () => {
          if (dead) return undefined;
          held();
          return new Promise<void>((resolve) => {
            letGo = resolve;
          });
        }),
    },
  );
  const hear = (fn: (e: { data: WriterAnswer }) => void): void => {
    answers.add(fn);
    for (const data of unheard.splice(0)) queueMicrotask(() => fn({ data }));
  };
  const port: WriterPort & {
    readonly terminated: boolean;
    fail(message: string): void;
    end(): void;
    failLoad(message: string): void;
  } = {
    postMessage(call: WriterCall) {
      if (terminated) throw new Error('posted to a terminated worker');
      if (dead) return;
      calls += 1;
      if (crashAfter !== undefined && calls > crashAfter) {
        dead = true;
        queueMicrotask(() => port.fail('the writer crashed'));
        return;
      }
      if (loadFails) {
        queueMicrotask(() => port.failLoad('the engine remote did not load'));
        return;
      }
      take(structuredClone(call));
    },
    addEventListener(
      type: 'message' | 'error',
      fn: ((e: { data: WriterAnswer }) => void) | ((e: { message?: string }) => void),
    ) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the type names which listener it is
      if (type === 'message') hear(fn as (e: { data: WriterAnswer }) => void);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above
      else errors.add(fn as (e: { message?: string }) => void);
    },
    terminate() {
      terminated = true;
      letGo?.();
    },
    get terminated() {
      return terminated;
    },
    end() {
      dead = true;
      letGo?.();
    },
    /** As a worker whose script failed to load. */
    fail(message) {
      for (const fn of errors) fn({ message });
    },
    /** As the shell's worker file when the engine remote, or its `serveWriter`, doesn't load. */
    failLoad(message) {
      for (const fn of answers) fn({ data: { failed: { name: 'Error', message, dom: false } } });
    },
  };
  return port;
}
