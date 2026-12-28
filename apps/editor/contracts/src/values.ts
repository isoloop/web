// The editor's plain values: ids, names, limits and keys, with no topic and no
// Isoloop code, so a part that only needs these (the native builds' shell, the
// generator) doesn't load the bus. `editor-contracts` re-exports them.

/**
 * A fresh id for a `file.opened` record: every open gets its own, even of the
 * same file, so two tabs never share the engine's output file or a
 * checkpoint, and a checkpoint never resumes other bytes.
 */
export const newFileId = (): string => crypto.randomUUID();

/**
 * The most the editor keeps in memory where OPFS is missing, as UTF-8 bytes:
 * 60 MiB, decision 28's "60 MB". The engine's output and groups use it.
 */
export const MEMORY_MAX_BYTES = 60 * 1024 * 1024;

/**
 * The most `parse.errors` records the engine publishes for one file: those
 * of its first 100 lines with errors (decision 91), the ones the error list
 * shows. `parse.stats` counts every line with an error.
 */
export const ERRORS_PER_FILE = 100;

/**
 * Where generated and kept files go in OPFS: inside `editor/`, apart from the
 * bus's `isoloop/`, so "clear stored files" removes them (decision 29).
 */
export const STORED_DIR = ['editor', 'files'] as const;

/**
 * `<prefix>-<uuid>-<rest>`: the open's id, then the rest. `s`, so a name with
 * a line break in it, which a dropped file can have, matches too.
 */
const withId = (prefix: string, fileName: string): { id: string; name: string } | undefined => {
  const match = new RegExp(`^${prefix}-([^-]+(?:-[^-]+){4})-(.+)$`, 's').exec(fileName);
  const [, id, name] = match ?? [];
  return id && name ? { id, name } : undefined;
};

/**
 * The name a kept file gets in {@link STORED_DIR}: the open's id, so two
 * keeps never share a file, then the file's own name, so a reload can show
 * it ({@link keptFileOf}). Ids are `newFileId`'s UUIDs.
 */
export const keptFileName = (id: string, name: string): string => `kept-${id}-${name}`;

/** The id and the file's own name of a kept file's name, or undefined for another file. */
export const keptFileOf = (fileName: string): { id: string; name: string } | undefined =>
  withId('kept', fileName);

/**
 * The name a file in {@link STORED_DIR} is written under until it's whole:
 * the generator and `file.keep` write here, then rename it to `fileName`, so
 * a write cut short never shows under the final name. `id` is the open the
 * write is for, whose lock the shell holds while it runs, so a part whose
 * lock is free was left by a closed tab and can go ({@link partFileOf}).
 */
export const partFileName = (id: string, fileName: string): string => `part-${id}-${fileName}`;

/** The id and the final name of a part file's name, or undefined for another file. */
export const partFileOf = (fileName: string): { id: string; name: string } | undefined =>
  withId('part', fileName);

/**
 * The one key every record on the compacted topics (`query`,
 * `parse.checkpoint`) is published with. Compaction keeps the newest record
 * per key and never removes a record with no key, so a keyless publish would
 * grow the log forever. `parse.progress` and `parse.stats` are keyless and
 * keep only their last record instead.
 */
export const CURRENT = 'current';

/**
 * A fresh id for a plan on `query` (decision 88): the query box gives each
 * plan it publishes its own, and the engine copies it onto `parse.progress`,
 * so the output viewer can tell a late record of the last plan from one of
 * the new plan.
 */
export const newPlanId = (): string => crypto.randomUUID();

/** Most keys a stats map keeps: the engine's `STATS_MAX_KEYS`. */
export const STATS_MAX_KEYS = 256;
/** The longest key a stats map keeps, in UTF-16 code units: the engine's `STATS_MAX_KEY_LENGTH`. */
export const STATS_MAX_KEY_LENGTH = 64;

/** The app's two parts, by the names the shell and the topics use. */
export const PARTS = ['engine', 'editor'] as const;
/** One of {@link PARTS}. */
export type PartName = (typeof PARTS)[number];

/**
 * A part started on the main thread, or the engine in the native builds, as
 * the shell holds it: the block and crash controls call it (decisions 12 and
 * 93), and `stop` ends it.
 */
export interface PartHandle {
  stop: () => void;
  /** Keeps the thread the part runs on busy for {@link BLOCK_MS}. */
  block: () => void;
  /** Crashes the part as nothing supervises it: decision 93 says what that does. */
  crash: () => void;
}

/** How long the block control keeps a part busy (decision 12). */
export const BLOCK_MS = 3_000;

/**
 * Busy-waits for `ms`, as a long synchronous computation would: the thread
 * that runs it does nothing else meanwhile. The block control's work.
 */
export function busy(ms: number): void {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    // Nothing: the point is the wait.
  }
}

/**
 * How the isolate editor reads `parse.stats` (decisions 14 and 99), set by
 * the page's `?read=` and handed to the isolate as its `config`: `watch`
 * reads with `useWatch`, `topic` with `useTopic` from `earliest`.
 */
export type StatsReader = 'watch' | 'topic';

/** The isolate editor's `config`. */
export type EditorConfig = { read: StatsReader };

/** The reader an isolate editor's `config` names; with none, or any other, `watch`. */
export const statsReaderOf = (config: unknown): StatsReader =>
  typeof config === 'object' && config !== null && Reflect.get(config, 'read') === 'topic'
    ? 'topic'
    : 'watch';
