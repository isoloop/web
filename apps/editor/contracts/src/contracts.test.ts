import type { OutputOf, ReplyOutputOf } from '@isoloop/bus';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  STATS_MAX_KEY_LENGTH as ENGINE_MAX_KEY_LENGTH,
  STATS_MAX_KEYS as ENGINE_MAX_KEYS,
  type Checkpoint,
  type Page,
  type PageRequest,
  type ParseError,
  type ParseProgress,
  type ParseStats,
} from '../../engine/src/contract/engine.ts';
import type { QueryPlan } from '../../engine/src/contract/plan.ts';
import list, {
  keptFileName,
  keptFileOf,
  partFileName,
  partFileOf,
  fileKeep,
  fileOpened,
  newFileId,
  newPlanId,
  parseCheckpoint,
  parseErrors,
  parseProgress,
  parseStats,
  partBlock,
  query,
  resultsPage,
  STATS_MAX_KEY_LENGTH,
  STATS_MAX_KEYS,
  statsReaderOf,
} from './contracts.ts';
import { EDITOR_GRANTS, ENGINE_GRANTS } from './grants.ts';

const valid = (schema: (typeof list.topics)[number]['schema'], value: unknown): boolean => {
  const r = schema['~standard'].validate(value);
  if (r instanceof Promise) throw new Error('async schema');
  return r.issues === undefined;
};

/** What the bus keeps of a `query` record. */
const readQuery = (value: unknown): unknown => {
  const r = query.schema['~standard'].validate(value);
  if (r instanceof Promise || r.issues) throw new Error('refused');
  return r.value;
};

const keys = (n: number): Record<string, number> =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, 1]));
const statsWith = (map: 'byLevel' | 'byService' | 'fields', value: Record<string, number>) => ({
  records: 1,
  errors: 0,
  blank: 0,
  byLevel: {},
  byService: {},
  fields: {},
  other: { byLevel: 0, byService: 0, fields: 0 },
  [map]: value,
});
const checkpointWith = (stats: ReturnType<typeof statsWith>) => ({
  id: 'f1',
  offset: 0,
  line: 0,
  stats,
});

describe('the editor topics', () => {
  it('are decision 10’s seven, in its order, with decision 84’s file.keep after file.opened and decision 95’s part.block last', () => {
    expect(list.topics.map((t) => t.name)).toEqual([
      'file.opened.v1',
      'file.keep.v1',
      'query.v1',
      'parse.progress.v1',
      'parse.stats.v1',
      'parse.errors.v1',
      'parse.checkpoint.v1',
      'results.page.v1',
      'part.block.v1',
    ]);
  });

  it('carry the engine contract’s shapes', () => {
    // The query box adds the plan's id (decision 88) and the typed text; the rest is the contract's plan.
    expectTypeOf<Omit<OutputOf<typeof query>, 'planId' | 'text'>>().toEqualTypeOf<QueryPlan>();
    expectTypeOf<OutputOf<typeof query>['planId']>().toEqualTypeOf<string>();
    // The engine's bus wiring adds the open file's id and size (decisions 85
    // and 86), the plan's id and the output's line count (decision 88); the
    // rest is the contract's.
    expectTypeOf<
      Omit<
        OutputOf<typeof parseProgress>,
        'id' | 'size' | 'planId' | 'aggregate' | 'outputLines' | 'blocked'
      >
    >().toEqualTypeOf<Omit<ParseProgress, 'blocked'>>();
    // The page's own code, for an engine that can't send one (isoloop/web#526).
    expectTypeOf<OutputOf<typeof parseProgress>['blocked']>().toEqualTypeOf<
      ParseProgress['blocked'] | 'engine_down'
    >();
    expectTypeOf<OutputOf<typeof parseProgress>['planId']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<OutputOf<typeof parseProgress>['outputLines']>().toEqualTypeOf<number>();
    expectTypeOf<OutputOf<typeof parseProgress>['size']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<OutputOf<typeof parseProgress>['id']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<OutputOf<typeof parseStats>>().toEqualTypeOf<ParseStats>();
    // The bus wiring adds the file's id; the rest is the contract's.
    expectTypeOf<Omit<OutputOf<typeof parseErrors>, 'id'>>().toEqualTypeOf<ParseError>();
    expectTypeOf<OutputOf<typeof parseErrors>['id']>().toEqualTypeOf<string | undefined>();
    expect(valid(parseErrors.schema, { line: 1, reason: 'invalid_json' })).toBe(true);
    expect(valid(parseErrors.schema, { id: newFileId(), line: 1, reason: 'invalid_json' })).toBe(
      true,
    );
    expect(valid(parseErrors.schema, { id: '', line: 1, reason: 'invalid_json' })).toBe(false);
    expectTypeOf<OutputOf<typeof parseCheckpoint>>().toEqualTypeOf<Checkpoint>();
    expectTypeOf<OutputOf<typeof resultsPage>>().toEqualTypeOf<PageRequest>();
    expectTypeOf<ReplyOutputOf<typeof resultsPage>>().toEqualTypeOf<Page>();
  });

  it('take a file as a handle or a path, and nothing else', () => {
    const base = { id: 'f1', name: 'logs.ndjson', size: 3 };
    expect(valid(fileOpened.schema, { ...base, file: new Blob(['{}\n']) })).toBe(true);
    expect(valid(fileOpened.schema, { ...base, path: 'editor/logs.ndjson' })).toBe(true);
    expect(valid(fileOpened.schema, base)).toBe(false);
    expect(valid(fileOpened.schema, { ...base, file: '{}' })).toBe(false);
    expect(
      valid(fileOpened.schema, { ...base, file: new Blob(['{}\n']), path: 'editor/logs.ndjson' }),
    ).toBe(false);
    expect(valid(fileOpened.schema, { ...base, path: 'editor/logs.ndjson', bytes: 3 })).toBe(false);
  });

  it('ask to keep a file by id, and answer with a path or a known reason', () => {
    expect(valid(fileKeep.schema, { id: 'f1' })).toBe(true);
    expect(valid(fileKeep.schema, { id: '' })).toBe(false);
    expect(valid(fileKeep.schema, { id: 'f1', path: 'x' })).toBe(false);
    const reply = fileKeep.reply;
    if (!reply) throw new Error('file.keep has no reply schema');
    expect(valid(reply, { path: 'editor/files/a' })).toBe(true);
    for (const refused of ['no_space', 'no_opfs', 'not_open', 'failed'])
      expect(valid(reply, { refused })).toBe(true);
    expect(valid(reply, { refused: 'open_elsewhere' })).toBe(false);
    expect(valid(reply, { path: '' })).toBe(false);
    expect(valid(reply, { path: 'a', refused: 'no_space' })).toBe(false);
    expect(fileKeep.retention).toEqual({ kind: 'last-n', n: 8 });
  });

  it('name a kept file by its id and its own name, and read both back', () => {
    const id = newFileId();
    const name = keptFileName(id, 'my-logs - 2026.ndjson');
    expect(name).toBe(`kept-${id}-my-logs - 2026.ndjson`);
    expect(keptFileOf(name)).toEqual({ id, name: 'my-logs - 2026.ndjson' });
    expect(keptFileOf('logs-1mib-seed1.ndjson')).toBeUndefined();
    expect(keptFileOf(`kept-${id}-`)).toBeUndefined();
  });

  it('name a file being written by its open’s id and its final name, and read both back', () => {
    const id = newFileId();
    const name = partFileName(id, 'logs-1mib-seed1.ndjson');
    expect(name).toBe(`part-${id}-logs-1mib-seed1.ndjson`);
    expect(partFileOf(name)).toEqual({ id, name: 'logs-1mib-seed1.ndjson' });
    expect(partFileOf(keptFileName(id, 'a'))).toBeUndefined();
    expect(keptFileOf(name)).toBeUndefined();
  });

  it('read back a name with line breaks in it, so its part is swept and it’s listed by its own name', () => {
    const id = newFileId();
    const own = 'a\nb\r\n.ndjson';
    expect(keptFileOf(keptFileName(id, own))).toEqual({ id, name: own });
    expect(partFileOf(partFileName(id, own))).toEqual({ id, name: own });
  });

  it('keep the last file only, in memory', () => {
    expect(fileOpened.retention).toEqual({ kind: 'last-n', n: 1 });
    expect(list.topics.every((t) => t.durability === undefined)).toBe(true);
  });

  it('keep the plan and the checkpoint compacted, and only the last progress and stats', () => {
    expect(query.retention).toEqual({ kind: 'compacted' });
    expect(parseCheckpoint.retention).toEqual({ kind: 'compacted' });
    expect(parseProgress.retention).toEqual({ kind: 'last-n', n: 1 });
    expect(parseStats.retention).toEqual({ kind: 'last-n', n: 1 });
  });

  it('cap a page request at the engine’s 1,000 lines', () => {
    expect(valid(resultsPage.schema, { of: 'input', from: 0, count: 1_000 })).toBe(true);
    expect(valid(resultsPage.schema, { of: 'input', from: 0, count: 1_001 })).toBe(false);
    expect(valid(resultsPage.schema, { of: 'input', from: 0, count: 0 })).toBe(false);
  });

  it('take a reason code, and only a known one, for a page with no lines and a stopped parse', () => {
    const page = { of: 'output', from: 0, lines: [], cut: [], total: 0 };
    const reply = resultsPage.reply;
    if (!reply) throw new Error('results.page has no reply schema');
    expect(valid(reply, page)).toBe(true);
    expect(valid(reply, { ...page, unavailable: 'over_memory_cap' })).toBe(true);
    expect(valid(reply, { ...page, unavailable: 'incomplete_aggregate' })).toBe(true);
    expect(valid(reply, { ...page, unavailable: true })).toBe(false);
    expect(valid(reply, { ...page, unavailable: 'gone' })).toBe(false);
    const progress = {
      bytes: 0,
      lines: 0,
      outputBytes: 0,
      outputLines: 0,
      ms: 0,
      reparsedBytes: 0,
    };
    expect(valid(parseProgress.schema, progress)).toBe(true);
    for (const blocked of ['open_elsewhere', 'no_space', 'failed', 'engine_down'])
      expect(valid(parseProgress.schema, { ...progress, blocked })).toBe(true);
    expect(valid(parseProgress.schema, { ...progress, blocked: 'busy' })).toBe(false);
    expect(valid(parseProgress.schema, { ...progress, id: newFileId() })).toBe(true);
    expect(valid(parseProgress.schema, { ...progress, id: '' })).toBe(false);
    expect(valid(parseProgress.schema, { ...progress, id: newFileId(), size: 10 })).toBe(true);
    expect(valid(parseProgress.schema, { ...progress, size: -1 })).toBe(false);
    expect(valid(parseProgress.schema, { ...progress, id: undefined })).toBe(false);
    expect(valid(parseProgress.schema, { ...progress, planId: newPlanId() })).toBe(true);
    expect(valid(parseProgress.schema, { ...progress, planId: '' })).toBe(false);
    // Only there for a plan with an aggregate.
    expect(valid(parseProgress.schema, { ...progress, aggregate: true })).toBe(true);
    expect(valid(parseProgress.schema, { ...progress, aggregate: false })).toBe(false);
    expect(valid(parseProgress.schema, { ...progress, outputLines: -1 })).toBe(false);
    const { outputBytes: _bytes, ...noOutputBytes } = progress;
    expect(valid(parseProgress.schema, noOutputBytes)).toBe(false);
    expect(valid(query.schema, { planId: newPlanId() })).toBe(true);
    expect(valid(query.schema, { groupBy: ['service'], planId: newPlanId() })).toBe(true);
    expect(valid(query.schema, {})).toBe(false);
    expect(valid(query.schema, { planId: '' })).toBe(false);
  });

  it('keep the text a query was typed as, which a record may lack (isoloop/web#539)', () => {
    const typed = { filter: [{ field: 'n', eq: 7 }], planId: 'p1', text: 'n=7 ' };
    // The bus keeps what the schema gives, and it drops a field it doesn't know.
    expect(readQuery(typed)).toEqual(typed);
    expect(readQuery({ planId: 'p1', text: '' })).toEqual({ planId: 'p1', text: '' });
    expect(readQuery({ planId: 'p1' })).toEqual({ planId: 'p1' });
    expect(valid(query.schema, { planId: 'p1', text: 7 })).toBe(false);
    // An editor that restarts reads it back.
    expect(EDITOR_GRANTS.subscribe).toContain(query.name);
  });

  it('give each plan a fresh id', () => {
    expect(new Set(Array.from({ length: 100 }, newPlanId)).size).toBe(100);
  });

  it('give each open a fresh file id', () => {
    const ids = new Set(Array.from({ length: 100 }, newFileId));
    expect(ids.size).toBe(100);
    for (const id of ids)
      expect(valid(fileOpened.schema, { id, name: 'a', size: 0, path: 'p' })).toBe(true);
  });

  describe('cap the stats maps', () => {
    it('at the engine’s numbers', () => {
      expect(STATS_MAX_KEYS).toBe(ENGINE_MAX_KEYS);
      expect(STATS_MAX_KEY_LENGTH).toBe(ENGINE_MAX_KEY_LENGTH);
    });

    it.each(['byLevel', 'byService', 'fields'] as const)(
      'to 256 keys of 64 UTF-16 code units in %s, on parse.stats and in the checkpoint',
      (map) => {
        // 62 units and a surrogate pair make 64 units; one more makes 65 units
        // but only 64 code points, which Zod's own `max` would let through.
        const longest = `${'x'.repeat(62)}🚀`;
        const ok = [keys(256), { [longest]: 1 }];
        const bad = [keys(257), { [`${longest}y`]: 1 }];
        for (const value of ok) {
          expect(valid(parseStats.schema, statsWith(map, value))).toBe(true);
          expect(valid(parseCheckpoint.schema, checkpointWith(statsWith(map, value)))).toBe(true);
        }
        for (const value of bad) {
          expect(valid(parseStats.schema, statsWith(map, value))).toBe(false);
          expect(valid(parseCheckpoint.schema, checkpointWith(statsWith(map, value)))).toBe(false);
        }
      },
    );

    it('and keep a "__proto__" key as it is, on parse.stats and in the checkpoint', () => {
      // A computed key is an own property, as JSON.parse makes it.
      const map: Record<string, number> = { ['__proto__']: 2, a: 1 };
      expect(Object.keys(map)).toEqual(['__proto__', 'a']);
      for (const name of ['byLevel', 'byService', 'fields'] as const) {
        const stats = statsWith(name, map);
        const out = parseStats.schema['~standard'].validate(stats);
        if (out instanceof Promise || out.issues) throw new Error('refused');
        expect(Object.hasOwn(out.value[name], '__proto__')).toBe(true);
        expect(out.value[name]).toEqual(map);
        const checkpoint = parseCheckpoint.schema['~standard'].validate(checkpointWith(stats));
        if (checkpoint instanceof Promise || checkpoint.issues) throw new Error('refused');
        expect(Object.hasOwn(checkpoint.value.stats[name], '__proto__')).toBe(true);
        // It counts toward the 256.
        const full = { ...keys(255), ...map };
        expect(Object.keys(full)).toHaveLength(257);
        expect(valid(parseStats.schema, statsWith(name, full))).toBe(false);
      }
    });

    it('and refuse counts that aren’t whole numbers of 0 or more', () => {
      for (const bad of [-1, 1.5, '1', null]) {
        expect(valid(parseStats.schema, { ...statsWith('fields', {}), fields: { a: bad } })).toBe(
          false,
        );
      }
      // The same range as `records` and `other`: safe integers only.
      const top = Number.MAX_SAFE_INTEGER;
      expect(valid(parseStats.schema, statsWith('fields', { a: top }))).toBe(true);
      expect(valid(parseStats.schema, statsWith('fields', { a: top + 1 }))).toBe(false);
      expect(valid(parseStats.schema, { ...statsWith('fields', {}), records: top + 1 })).toBe(
        false,
      );
    });

    it('and refuse a map that isn’t a plain object', () => {
      const bad = [
        [],
        new Date(0),
        new Map([['a', 1]]),
        new Set(['a']),
        /a/,
        new Uint8Array([1, 2, 3]),
        new Blob(['{}']),
        new Error('a'),
      ];
      for (const map of ['byLevel', 'byService', 'fields'] as const) {
        for (const value of bad) {
          const stats = { ...statsWith(map, {}), [map]: value };
          expect(valid(parseStats.schema, stats)).toBe(false);
          expect(valid(parseCheckpoint.schema, { id: 'f1', offset: 0, line: 0, stats })).toBe(
            false,
          );
        }
        // No prototype is still a plain map.
        const bare: Record<string, number> = { a: 1 };
        Object.setPrototypeOf(bare, null);
        expect(valid(parseStats.schema, statsWith(map, bare))).toBe(true);
      }
    });

    it('and need the other counts', () => {
      const { other: _, ...withoutOther } = statsWith('fields', {});
      expect(valid(parseStats.schema, withoutOther)).toBe(false);
      expect(
        valid(parseStats.schema, {
          ...statsWith('fields', {}),
          other: { byLevel: -1, byService: 0, fields: 0 },
        }),
      ).toBe(false);
    });
  });

  it('name the part to block, and only a part', () => {
    expect(valid(partBlock.schema, { part: 'engine' })).toBe(true);
    expect(valid(partBlock.schema, { part: 'editor' })).toBe(true);
    expect(valid(partBlock.schema, { part: 'generator' })).toBe(false);
    expect(valid(partBlock.schema, { part: 'engine', ms: 10_000 })).toBe(false);
    expect(partBlock.retention).toEqual({ kind: 'last-n', n: 1 });
  });

  it('are each read or written by a remote, through its grants', () => {
    // The grants name topics exactly, with no `*`, so a plain lookup is the match.
    const all = [ENGINE_GRANTS, EDITOR_GRANTS].flatMap((g) => g.publish.concat(g.subscribe));
    const names = list.topics.map((t) => t.name);
    expect(names.filter((t) => !all.includes(t))).toEqual([]);
    expect(all.filter((t) => !names.includes(t))).toEqual([]);
  });
});

describe('statsReaderOf (decision 99)', () => {
  it('reads with useTopic only when the config says so, and with a watch otherwise', () => {
    expect(statsReaderOf({ read: 'topic' })).toBe('topic');
    expect(statsReaderOf({ read: 'watch' })).toBe('watch');
    for (const config of [undefined, null, 'topic', {}, { read: 'Topic' }])
      expect(statsReaderOf(config)).toBe('watch');
  });
});
