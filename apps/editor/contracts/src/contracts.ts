// The large-file editor's topics (M9, decision 10). The bus worker imports this
// module by URL to check every record; the shell imports it for
// `contracts.list`; the remotes import it for the topic refs. The shapes follow
// the engine's contract (apps/editor/engine/src/contract/engine.ts and
// plan.ts), and contracts.test.ts checks that they agree.
import { contracts, topic } from '@isoloop/bus';
import { z } from 'zod';

// No `new Function` fast path (decision 31): the app's CSP has no
// 'unsafe-eval', and Zod would otherwise probe for it and Firefox would log a
// CSP violation in every worker.
z.config({ jitless: true });

const count = z.number().int().nonnegative();
const fileId = z.string().min(1);

const opened = { id: fileId, name: z.string(), size: count };

/**
 * A file to parse (decision 9): a dropped `File` as a handle, never its bytes,
 * or the OPFS path of a generated or kept one. Memory only, the last one: a
 * restarted engine reads it again from `earliest` (decision 27).
 */
export const fileOpened = topic('file.opened.v1', {
  schema: z.union([
    z.object({ ...opened, file: z.instanceof(Blob) }),
    z.object({ ...opened, path: z.string().min(1) }),
  ]),
  retention: { kind: 'last-n', n: 1 },
});

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** The engine's `QueryPlan`; `checkPlan` still decides whether it can run. */
export const plan = z.object({
  filter: z.array(z.object({ field: z.string(), eq: scalar })).exactOptional(),
  map: z.array(z.string()).exactOptional(),
  groupBy: z.array(z.string()).exactOptional(),
  aggregate: z.record(z.string(), z.object({ fn: z.literal('count') })).exactOptional(),
});

/** The current plan, from the query box. Compacted: the engine needs only the newest. */
export const query = topic('query.v1', { schema: plan, retention: { kind: 'compacted' } });

/** The engine's `ParseProgress`. Watched: readers want the newest, not every step. */
export const parseProgress = topic('parse.progress.v1', {
  schema: z.object({
    bytes: count,
    lines: count,
    ms: z.number().nonnegative(),
    reparsedBytes: count,
  }),
  retention: { kind: 'compacted' },
});

const stats = z.object({
  records: count,
  errors: count,
  blank: count,
  byLevel: z.record(z.string(), count),
  byService: z.record(z.string(), count),
  fields: z.record(z.string(), count),
});

/** The engine's `ParseStats`. Changes thousands of times a second during a parse, so it's watched. */
export const parseStats = topic('parse.stats.v1', {
  schema: stats,
  retention: { kind: 'compacted' },
});

/** Lines that aren't records, read with `subscribe` so none is skipped. */
export const parseErrors = topic('parse.errors.v1', {
  schema: z.object({
    line: z.number().int().positive(),
    reason: z.enum(['invalid_json', 'not_an_object']),
  }),
  retention: { kind: 'last-n', n: 1_000 },
});

/** Where the parse got to; a restarted engine resumes from it (decision 27). */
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
  }),
  retention: { kind: 'last-n', n: 64 },
});

export default contracts(
  fileOpened,
  query,
  parseProgress,
  parseStats,
  parseErrors,
  parseCheckpoint,
  resultsPage,
);
