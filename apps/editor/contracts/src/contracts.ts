// The large-file editor's topics (M9, decision 10). The bus worker imports this
// module by URL to check every record; the shell imports it for
// `contracts.list`; the remotes import it for the topic refs. The shapes follow
// the engine's contract (apps/editor/engine/src/contract/engine.ts and
// plan.ts), and contracts.test.ts checks that they agree.
import { contracts, topic, type OutputOf, type ReplyOutputOf } from '@isoloop/bus';
import { z } from 'zod';
import { PARTS, STATS_MAX_KEY_LENGTH, STATS_MAX_KEYS } from './values.ts';

// No `new Function` fast path (decision 31): the app's CSP has no
// 'unsafe-eval', and Zod would otherwise probe for it and Firefox would log a
// CSP violation in every worker.
z.config({ jitless: true });

export * from './values.ts';

const count = z.number().int().nonnegative();
const fileId = z.string().min(1);

const opened = { id: fileId, name: z.string(), size: count };

/**
 * A file to parse (decision 9): a dropped `File` as a handle, never its bytes,
 * or the OPFS path of a generated or kept one. Memory only, the last one: a
 * restarted engine reads it again from `earliest` (decision 27). Its `id` is
 * fresh for each open ({@link newFileId}).
 */
export const fileOpened = topic('file.opened.v1', {
  // Strict, so a record with both `file` and `path`, or any other key, is refused.
  schema: z.union([
    z.strictObject({ ...opened, file: z.instanceof(Blob) }),
    z.strictObject({ ...opened, path: z.string().min(1) }),
  ]),
  retention: { kind: 'last-n', n: 1 },
});

/**
 * "Keep for later" (decision 84): the shell asks, the engine copies the open
 * file into OPFS in its worker and answers with the path, or with why not.
 * A request may come twice: the same id gets the same answer, and one copy.
 */
export const fileKeep = topic('file.keep.v1', {
  schema: z.strictObject({ id: fileId }),
  reply: z.union([
    z.strictObject({ path: z.string().min(1) }),
    z.strictObject({ refused: z.enum(['no_space', 'no_opfs', 'not_open', 'failed']) }),
  ]),
  retention: { kind: 'last-n', n: 8 },
});

/** A `file.keep` reply: the kept file's OPFS path, or why it wasn't kept. */
export type KeepReply = ReplyOutputOf<typeof fileKeep>;

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** The engine's `QueryPlan`; `checkPlan` still decides whether it can run. */
export const plan = z.object({
  filter: z.array(z.object({ field: z.string(), eq: scalar })).exactOptional(),
  map: z.array(z.string()).exactOptional(),
  groupBy: z.array(z.string()).exactOptional(),
  aggregate: z.record(z.string(), z.object({ fn: z.literal('count') })).exactOptional(),
});

const planId = z.string().min(1);

/**
 * The current plan, from the query box, under {@link CURRENT}: compaction
 * keeps only the newest. `planId` is fresh for each plan published
 * ({@link newPlanId}); the engine runs the plan without it. `text` is what
 * was typed, from the editor's isolate: one that restarts fills its box with
 * it, since the plan can't give it back (isoloop/web#539). The engine ignores it.
 */
export const query = topic('query.v1', {
  schema: plan.extend({ planId, text: z.string().exactOptional() }),
  retention: { kind: 'compacted' },
});

/** A `query` record's value, as readers get it. */
export type Query = OutputOf<typeof query>;

/**
 * The engine's `ParseProgress`, keyless, the last one only. Watched: readers
 * want the newest, not every step. `id` is the open file's, from
 * `file.opened` (decision 85): a reader keeps what it has while the id stays
 * the same, as after a restart that resumes, and starts again when it
 * changes. `size` is the file's size in bytes, as the engine reads it
 * (decision 86): the viewer sizes its scroll range by it. The record an
 * engine publishes at start, before any file, has neither.
 *
 * `outputLines` is the current plan's output line count, and `outputBytes`
 * the input bytes that output is made from so far; both start again at 0
 * with a new plan. `planId` is the plan's, from `query`, once one is
 * published (decision 88): the output viewer keeps its pages while the id
 * and the plan stay the same, and starts again when either changes.
 */
export const parseProgress = topic('parse.progress.v1', {
  schema: z.object({
    id: fileId.exactOptional(),
    size: count.exactOptional(),
    planId: planId.exactOptional(),
    /**
     * There when the plan `planId` names has an aggregate. Its lines are
     * partial until `outputBytes` reaches `size`, so after a stop
     * (`blocked`) before that the viewer shows none of them
     * (isoloop/web#508).
     */
    aggregate: z.literal(true).exactOptional(),
    bytes: count,
    lines: count,
    outputBytes: count,
    outputLines: count,
    ms: z.number().nonnegative(),
    reparsedBytes: count,
    /**
     * Why nothing goes on with the parse (decision 78). The engine sends the
     * first three. `engine_down` is the page's: the engine's worker stopped
     * for good, as after a fourth crash in a row, so it can't say so itself.
     * The page repeats the last record that named a file, with this code
     * (isoloop/web#526), or the last one when none did (isoloop/web#546).
     */
    blocked: z.enum(['open_elsewhere', 'no_space', 'failed', 'engine_down']).exactOptional(),
  }),
  retention: { kind: 'last-n', n: 1 },
});

/** A `parse.progress` record's value, as readers get it: the engine's `ParseProgress`. */
export type Progress = OutputOf<typeof parseProgress>;

const isCount = (value: unknown): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * A stats map: at most 256 keys of at most 64 UTF-16 code units, each to a
 * count, so the stats stay near 105 KiB. Checked by hand, not with
 * `z.record`: the bus keeps the schema's output, and `z.record` builds a new
 * object without a `"__proto__"` key, which is a key like any other here.
 * Zod's `max` would also count code points, not UTF-16 code units. `z.custom`
 * has no JSON Schema, which these topics don't need: no agent reads them.
 */
const counts = z.custom<Record<string, number>>(
  (value) => {
    if (typeof value !== 'object' || value === null) return false;
    // A plain object only, as `z.record` took: not an array, a Date, a Map or a typed array.
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    const keys = Object.keys(value);
    return (
      keys.length <= STATS_MAX_KEYS &&
      keys.every((key) => key.length <= STATS_MAX_KEY_LENGTH && isCount(Reflect.get(value, key)))
    );
  },
  {
    message: `a map of at most ${STATS_MAX_KEYS} keys, each at most ${STATS_MAX_KEY_LENGTH} UTF-16 code units, to counts`,
  },
);

const stats = z.object({
  records: count,
  errors: count,
  blank: count,
  byLevel: counts,
  byService: counts,
  fields: counts,
  other: z.object({ byLevel: count, byService: count, fields: count }),
});

/** The engine's `ParseStats`, keyless, the last one only. Changes thousands of times a second during a parse, so it's watched. */
export const parseStats = topic('parse.stats.v1', {
  schema: stats,
  retention: { kind: 'last-n', n: 1 },
});

/** A `parse.stats` record's value: the engine's `ParseStats`. */
export type Stats = OutputOf<typeof parseStats>;

/**
 * Lines that aren't records, read with `subscribe` so none is skipped: those
 * of each file's first {@link ERRORS_PER_FILE} lines with errors, the ones
 * the error list shows. The engine's bus wiring counts them from the stats,
 * which a restarted engine resumes from the checkpoint, so the limit holds
 * across a restart; `parse.stats` counts every line with an error. At least
 * once: an engine that restarts from a checkpoint older than errors it sent
 * sends them again, so a reader keeps one entry per line. `id` is the
 * file's, from `file.opened`: the wiring adds it, as on `parse.progress`, so
 * a reader that reads from `earliest` keeps only the open file's errors. The
 * topic keeps the last 1,000, so it holds the open file's.
 */
export const parseErrors = topic('parse.errors.v1', {
  schema: z.object({
    id: fileId.exactOptional(),
    line: z.number().int().positive(),
    reason: z.enum(['invalid_json', 'not_an_object']),
  }),
  retention: { kind: 'last-n', n: 1_000 },
});

/** A `parse.errors` record's value: the engine's `ParseError`. */
export type LineError = OutputOf<typeof parseErrors>;

/** Where the parse got to, under {@link CURRENT}; a restarted engine resumes from it (decision 27). */
export const parseCheckpoint = topic('parse.checkpoint.v1', {
  schema: z.object({ id: fileId, offset: count, line: count, stats }),
  retention: { kind: 'compacted' },
});

const of = z.enum(['input', 'output']);

/** Pages of the input or the output, by `request` (decision 11): each reply stays under 256 KiB. */
export const resultsPage = topic('results.page.v1', {
  schema: z.object({ of, from: count, count: z.number().int().min(1).max(1_000) }),
  reply: z.object({
    of,
    from: count,
    lines: z.array(z.string()),
    cut: z.array(count),
    total: count,
    unavailable: z.enum(['over_memory_cap', 'incomplete_aggregate']).exactOptional(),
  }),
  retention: { kind: 'last-n', n: 64 },
});

/** A `results.page` reply, as the asker gets it: the engine's `Page`. */
export type PageReply = ReplyOutputOf<typeof resultsPage>;

/**
 * Blocks a part for {@link BLOCK_MS} (decisions 12 and 95): the shell
 * publishes the part's name, and the part busy-loops in its own handler, on
 * whatever thread it runs. Memory, the last one: each part reads from
 * `latest`, so a part that restarts never blocks on a record from before.
 */
export const partBlock = topic('part.block.v1', {
  schema: z.strictObject({ part: z.enum(PARTS) }),
  retention: { kind: 'last-n', n: 1 },
});

export default contracts(
  fileOpened,
  fileKeep,
  query,
  parseProgress,
  parseStats,
  parseErrors,
  parseCheckpoint,
  resultsPage,
  partBlock,
);
