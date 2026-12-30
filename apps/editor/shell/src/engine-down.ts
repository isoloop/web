// An engine in a worker that is down for good, after its fourth crash in a
// row, sends nothing more, so the page says it on `parse.progress` in its
// place (isoloop/web#526): the last record that named a file, with
// `blocked: 'engine_down'`. The output viewer then knows that a count of part
// of the file will never be finished. Not the last record as it is: a
// restarted engine's first names no file, and the viewer keeps its lines then.
// Only when no record ever named a file does it repeat one that names none, so
// the editor says that the engine stopped then too (isoloop/web#546).
//
// The Isoloop build publishes it on the bus (`watchEngineDown`), and again when
// the bus restarts, since it has lost the record then (isoloop/web#517); native +
// worker's page store sets it (src/native/store.ts). Only types come from
// Isoloop, erased at build, so the native builds carry none of its code: the
// page hands `watchEngineDown` its topic.
import type { KernelEvents } from '@isoloop/host';
import type { parseProgress, Progress } from 'editor-contracts';
import type { KernelBus } from 'editor-contracts/bus';

/** The newest progress that named a file, or the newest while none has, and what to say on it once the engine is down. */
export interface LastNamed {
  heard(progress: Progress): void;
  /** The record that says the engine is down, or `undefined` when none was ever heard: the engine never started. */
  down(): Progress | undefined;
}

export function lastNamed(): LastNamed {
  let last: Progress | undefined;
  return {
    heard(progress) {
      if (progress.id !== undefined || last?.id === undefined) last = progress;
    },
    down: () => last && { ...last, blocked: 'engine_down' },
  };
}

/** What the watch needs of the kernel. */
export type DownKernel = Pick<KernelBus, 'subscribe' | 'publish'> & {
  on<E extends 'isolate:failed' | 'bus:crash'>(
    event: E,
    fn: (e: KernelEvents[E]) => void,
  ): () => void;
};

/**
 * Publishes `engine_down` on `parse.progress` once the kernel says the engine
 * is down for good. Made before the engine is spawned, so every record is
 * heard.
 *
 * What the page has heard can be behind the bus then, so it reads the topic
 * once more first. The kernel ends the engine's connection before
 * `isolate:failed`, and the new subscription and the publish follow on the
 * same channel: what it reads is the engine's last record, and nothing of the
 * engine's can come after the page's. A bus that crashed since the page last
 * heard the engine may hold no record to read: the page then publishes from
 * what it heard at once, and again if the bus does hold one.
 * @param topic `parse.progress`.
 * @param engineId The engine isolate's id (src/parts.ts).
 * @returns Stops watching.
 */
export function watchEngineDown(
  kernel: DownKernel,
  topic: typeof parseProgress,
  engineId = 'engine',
): () => void {
  const named = lastNamed();
  let failed = false;
  /** The bus crashed since the last record the page heard: it may hold none. */
  let emptied = false;
  const say = (): void => {
    const down = named.down();
    if (down) kernel.publish(topic, down).catch((err: unknown) => console.error(err));
  };
  const offs = [
    kernel.subscribe(
      topic,
      (r) => {
        emptied = false;
        named.heard(r.value);
      },
      { from: 'earliest' },
    ),
    kernel.on('bus:crash', () => {
      emptied = true;
      if (failed) say();
    }),
    kernel.on('isolate:failed', (e) => {
      if (e.id !== engineId) return;
      failed = true;
      let said = false;
      const off = kernel.subscribe(
        topic,
        (r) => {
          if (said) return;
          said = true;
          off();
          // The page's own, from below or after a bus crash: said already.
          if (r.value.blocked === 'engine_down') return;
          named.heard(r.value);
          say();
        },
        { from: 'earliest' },
      );
      offs.push(off);
      if (emptied) say();
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
