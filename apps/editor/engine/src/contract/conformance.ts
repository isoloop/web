// The Engine conformance suite (M9, decision 13). An engine passes when this
// suite passes against it: call `describeEngineConformance` from the engine's
// own test file. Every engine, the TypeScript one now and the WASM, Rust and
// native ones later, is held to the same files and the same output.

// Engine calls are one at a time, by the contract, so the loops await each.
/* oxlint-disable eslint/no-await-in-loop */

import { beforeAll, describe, expect, it } from 'vitest';
import {
  MAX_SLICE_MS,
  PAGE_MAX_CHARS,
  PAGE_MAX_LINES,
  STATS_MAX_KEY_LENGTH,
  STATS_MAX_KEYS,
  type Checkpoint,
  type Engine,
  type EngineInput,
  type ParseError,
  type ParseStats,
  type ParseStep,
} from './engine.ts';
import type { Expected } from './fixtures/expected.ts';
import expectedJson from './fixtures/expected.json';
import { FIXTURES, generate, sha256 } from './fixtures/generate.ts';
import { splitLines } from './fixtures/oracle.ts';
import { PLANS } from './fixtures/plans.ts';
import {
  SMALL_ERRORS,
  SMALL_INPUT,
  SMALL_OUTPUTS,
  SMALL_STATS,
  SMALL_TEXT,
} from './fixtures/small.ts';
import { isJsonObject, matches, type QueryPlan } from './plan.ts';

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- our own file, written by write-expected.ts
const expected = expectedJson as Expected;

const plan = (name: string): QueryPlan => {
  const found = PLANS[name];
  if (!found) throw new Error(`no plan named ${name}`);
  return found;
};

const fileOf = (id: string, content: string | Uint8Array<ArrayBuffer>): EngineInput => ({
  id,
  name: `${id}.ndjson`,
  blob: new Blob([content]),
});

interface Run {
  last: ParseStep;
  steps: number;
  errors: ParseError[];
  durations: number[];
}

/** Calls `parse` until it says `done`, running `between` after each call. */
async function runToDone(
  engine: Engine,
  between?: (step: ParseStep, index: number) => Promise<void> | void,
  options?: { sliceMs?: number },
): Promise<Run> {
  const errors: ParseError[] = [];
  const durations: number[] = [];
  for (let steps = 1; steps < 1_000_000; steps += 1) {
    const started = performance.now();
    const step = await engine.parse(options);
    durations.push(performance.now() - started);
    errors.push(...step.errors);
    await between?.(step, steps);
    if (step.done) return { last: step, steps, errors, durations };
  }
  throw new Error('parse never said done');
}

/** Runs to done after a resume from `from`, checking nothing goes back below it. */
async function resumeToDone(engine: Engine, from: Checkpoint): Promise<Run> {
  let offset = from.offset;
  const run = await runToDone(engine, (step) => {
    expect(step.progress.bytes).toBeGreaterThanOrEqual(from.offset);
    expect(step.progress.lines).toBeGreaterThanOrEqual(from.line);
    expect(step.checkpoint.offset).toBeGreaterThanOrEqual(offset);
    offset = step.checkpoint.offset;
    expect(step.progress.reparsedBytes).toBeGreaterThanOrEqual(0);
    expect(step.progress.reparsedBytes).toBeLessThanOrEqual(from.offset);
  });
  // Page totals may lag progress.lines during the re-read, but not once done.
  const { total } = await engine.page({ of: 'input', from: 0, count: 1 });
  expect(total).toBe(run.last.progress.lines);
  return run;
}

/** Every line of the input or the output, a page at a time. */
async function readAll(engine: Engine, of: 'input' | 'output'): Promise<string[]> {
  const lines: string[] = [];
  for (;;) {
    const page = await engine.page({ of, from: lines.length, count: PAGE_MAX_LINES });
    expect(page.from).toBe(lines.length);
    lines.push(...page.lines);
    if (page.lines.length === 0 || lines.length >= page.total) return lines;
  }
}

const CAPPED = ['byLevel', 'byService', 'fields'] as const;

/** Every stats map within its cap: at most 256 keys, none over 64 UTF-16 code units. */
function expectWithinCap(stats: ParseStats): void {
  for (const map of CAPPED) {
    const keys = Object.keys(stats[map]);
    expect(keys.length, map).toBeLessThanOrEqual(STATS_MAX_KEYS);
    expect(
      keys.filter((key) => key.length > STATS_MAX_KEY_LENGTH),
      map,
    ).toEqual([]);
  }
}

const median = (values: number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

export interface ConformanceOptions {
  /**
   * The engine with output and groups in memory, capped at `maxBytes` of
   * UTF-8 (decision 28), so the suite can pass the cap with a small file.
   */
  withMemoryCap: (maxBytes: number) => Engine;
}

export function describeEngineConformance(
  name: string,
  create: () => Engine,
  { withMemoryCap }: ConformanceOptions,
): void {
  describe(`Engine conformance: ${name}`, () => {
    describe('the hand-written file', () => {
      it('counts records, blanks and errors as the contract says', async () => {
        const engine = create();
        await engine.open(fileOf('small', SMALL_TEXT));
        const run = await runToDone(engine);
        expect(run.last.stats).toEqual(SMALL_STATS);
        expect(run.errors).toEqual(SMALL_ERRORS);
        expect(run.last.progress.bytes).toBe(new TextEncoder().encode(SMALL_TEXT).length);
        expect(run.last.progress.lines).toBe(SMALL_INPUT.length);
        expect(run.last.checkpoint).toMatchObject({ id: 'small', line: SMALL_INPUT.length });
      });

      it('pages the input lines without the byte-order mark and the \\r', async () => {
        const engine = create();
        await engine.open(fileOf('small', SMALL_TEXT));
        await runToDone(engine);
        expect(await readAll(engine, 'input')).toEqual(SMALL_INPUT);
        const page = await engine.page({ of: 'input', from: 7, count: 2 });
        expect(page).toEqual({
          of: 'input',
          from: 7,
          lines: SMALL_INPUT.slice(7, 9),
          cut: [],
          total: SMALL_INPUT.length,
        });
      });

      it.each(Object.keys(SMALL_OUTPUTS))('outputs plan %s', async (planName) => {
        const engine = create();
        engine.query(plan(planName));
        await engine.open(fileOf('small', SMALL_TEXT));
        await runToDone(engine);
        expect(await readAll(engine, 'output')).toEqual(SMALL_OUTPUTS[planName]);
      });

      it('counts 0 with no groupBy, and has no group when no record matches', async () => {
        const none = [{ field: 'level', eq: 'fatal' }];
        const engine = create();
        engine.query({ filter: none, aggregate: { count: { fn: 'count' } } });
        await engine.open(fileOf('small', SMALL_TEXT));
        // As in SQL, the count's one line is there from the first step.
        await engine.parse({ sliceMs: 1 });
        expect((await engine.page({ of: 'output', from: 0, count: 10 })).total).toBe(1);
        await runToDone(engine);
        expect(await readAll(engine, 'output')).toEqual(['{"count":0}']);
        engine.query({ filter: none, groupBy: ['service'], aggregate: { count: { fn: 'count' } } });
        await runToDone(engine);
        expect(await readAll(engine, 'output')).toEqual([]);
      });

      it.each<[string, QueryPlan]>([
        ['a map and an aggregate', { map: ['msg'], aggregate: { count: { fn: 'count' } } }],
        ['a groupBy with no aggregate', { groupBy: ['service'] }],
        ['an empty map', { map: [] }],
        ['an empty groupBy', { groupBy: [], aggregate: { count: { fn: 'count' } } }],
        ['an infinite eq', { filter: [{ field: 'n', eq: Infinity }] }],
        ['a NaN eq', { filter: [{ field: 'n', eq: Number.NaN }] }],
        ['an empty path segment', { filter: [{ field: 'http..status', eq: 1 }] }],
        [
          'an aggregate named like a group field',
          { groupBy: ['count'], aggregate: { count: { fn: 'count' } } },
        ],
      ])('refuses a plan with %s, keeping the one before', async (_, bad) => {
        const engine = create();
        engine.query(plan('errors'));
        expect(() => engine.query(bad)).toThrow(TypeError);
        await engine.open(fileOf('small', SMALL_TEXT));
        await runToDone(engine);
        expect(await readAll(engine, 'output')).toEqual(SMALL_OUTPUTS['errors']);
      });
    });

    describe('edge cases', () => {
      it('parses an empty file', async () => {
        const engine = create();
        await engine.open(fileOf('empty', ''));
        const run = await runToDone(engine);
        expect(run.last.progress).toMatchObject({ bytes: 0, lines: 0 });
        expect(run.last.stats.records).toBe(0);
        expect(await engine.page({ of: 'input', from: 0, count: 10 })).toMatchObject({
          lines: [],
          total: 0,
        });
      });

      it('counts a last line with no \\n after it', async () => {
        const engine = create();
        await engine.open(fileOf('tail', '{"a":1}\n{"a":2}'));
        const run = await runToDone(engine);
        expect(run.last.stats.records).toBe(2);
        expect(run.last.checkpoint.offset).toBe(15);
        expect(await readAll(engine, 'input')).toEqual(['{"a":1}', '{"a":2}']);
      });

      it('decodes a character that falls across a 1 MB read', async () => {
        // A long first line, so the second line's 4-byte emoji starts 2 bytes
        // before 1 MiB and a reader in 1 MiB pieces gets it in two halves.
        const padLength = (1 << 20) - 11;
        const first = `{"pad":"${'x'.repeat(padLength - 10)}"}`;
        const second = '{"msg":"🚀 ü"}';
        const engine = create();
        await engine.open(fileOf('split', `${first}\n${second}\n`));
        const run = await runToDone(engine);
        expect(run.last.stats.records).toBe(2);
        expect(await engine.page({ of: 'input', from: 1, count: 1 })).toMatchObject({
          lines: [second],
        });
        engine.query({ filter: [{ field: 'msg', eq: '🚀 ü' }], map: ['msg'] });
        await runToDone(engine);
        expect(await readAll(engine, 'output')).toEqual([second]);
        // The first line is longer than a page may carry: it comes cut.
        const page = await engine.page({ of: 'input', from: 0, count: 2 });
        expect(page.lines).toEqual([first.slice(0, PAGE_MAX_CHARS)]);
        expect(page.cut).toEqual([0]);
      });

      it('parses lines longer than a 1 MB read and every line after them', async () => {
        const lines = [
          '{"n":0}',
          `{"n":1,"pad":"${'x'.repeat(1_600_000)}"}`,
          `{"n":2,"pad":"${'x'.repeat(2_300_000)}"}`,
          '{"n":3}',
        ];
        const text = `${lines.join('\n')}\n`;
        const engine = create();
        await engine.open(fileOf('long-lines', text));
        const run = await runToDone(engine);
        expect(run.last.stats).toMatchObject({ records: 4, errors: 0 });
        expect(run.last.checkpoint.offset).toBe(new TextEncoder().encode(text).length);
        expect(run.last.progress.lines).toBe(4);
        // A plan set after the parse builds its output from the file again.
        engine.query({ map: ['n'] });
        await runToDone(engine);
        expect(await readAll(engine, 'output')).toEqual([
          '{"n":0}',
          '{"n":1}',
          '{"n":2}',
          '{"n":3}',
        ]);
      });

      it('parses a line whose \\r\\n falls across a 1 MB read', async () => {
        // The \r is the last byte of the first 1 MiB, the \n the first of the next.
        const first = `{"pad":"${'x'.repeat((1 << 20) - 11)}"}`;
        expect(first.length).toBe((1 << 20) - 1);
        const text = `${first}\r\n{"ok":true}\r\n`;
        const engine = create();
        await engine.open(fileOf('crlf', text));
        const run = await runToDone(engine);
        expect(run.last.stats).toMatchObject({ records: 2, errors: 0 });
        expect(run.last.checkpoint.offset).toBe(text.length);
        expect(await engine.page({ of: 'input', from: 1, count: 1 })).toMatchObject({
          lines: ['{"ok":true}'],
        });
      });

      it(`keeps a page under ${PAGE_MAX_CHARS} characters and gives at least one line`, async () => {
        const long = `{"msg":"${'y'.repeat(30_000)}"}`;
        const engine = create();
        await engine.open(fileOf('long', `${long}\n`.repeat(10)));
        await runToDone(engine);
        const page = await engine.page({ of: 'input', from: 0, count: 10 });
        expect(page.lines.length).toBe(3);
        expect(page.cut).toEqual([]);
        expect(page.total).toBe(10);
        const last = await engine.page({ of: 'input', from: 9, count: 10 });
        expect(last.lines).toEqual([long]);
        expect(await engine.page({ of: 'input', from: 10, count: 10 })).toMatchObject({
          lines: [],
          total: 10,
        });
      });

      it('refuses slices and pages out of range', async () => {
        const engine = create();
        await engine.open(fileOf('small', SMALL_TEXT));
        await expect(engine.parse({ sliceMs: 0 })).rejects.toThrow(RangeError);
        await expect(engine.parse({ sliceMs: MAX_SLICE_MS + 1 })).rejects.toThrow(RangeError);
        await expect(engine.page({ of: 'input', from: 0, count: 0 })).rejects.toThrow(RangeError);
        await expect(
          engine.page({ of: 'input', from: 0, count: PAGE_MAX_LINES + 1 }),
        ).rejects.toThrow(RangeError);
        await expect(engine.page({ of: 'input', from: -1, count: 1 })).rejects.toThrow(RangeError);
      });

      it('lets go of the file on close and refuses a checkpoint from another file', async () => {
        const engine = create();
        await engine.open(fileOf('small', SMALL_TEXT));
        const { last } = await runToDone(engine);
        await engine.close();
        await expect(engine.page({ of: 'input', from: 0, count: 1 })).rejects.toThrow();
        await expect(engine.parse()).rejects.toThrow();
        await expect(engine.open(fileOf('other', SMALL_TEXT), last.checkpoint)).rejects.toThrow();
      });

      it('caps the stats maps, keeping keys in the order written', async () => {
        const k64 = 'a'.repeat(STATS_MAX_KEY_LENGTH);
        const k65 = 'b'.repeat(STATS_MAX_KEY_LENGTH + 1);
        const f = Array.from({ length: 250 }, (_, i) => `f${i}`);
        const text = [
          // Keys of 64 code units are kept, of 65 never: level, and one field.
          JSON.stringify({ level: k65, service: k64, [k64]: 1, [k65]: 1 }),
          // A key like any other, though `counts["__proto__"] = 1` would set the prototype.
          '{"__proto__":1,"level":"__proto__","service":"__proto__"}',
          // Another, which `key in counts` or `counts[key] !== undefined` would take as already kept.
          '{"constructor":1,"level":"constructor","service":"constructor"}',
          // 250 more fields: 255 kept.
          JSON.stringify(Object.fromEntries(f.map((key) => [key, 1]))),
          // "b" is the 256th; "7", though Object.keys lists it first, and "c" aren't kept.
          '{"b":1,"7":2,"c":3,"level":"x"}',
          '{"7":1,"level":"y"}',
        ].join('\n');
        const engine = create();
        await engine.open(fileOf('capped', text));
        const run = await runToDone(engine);
        // Computed keys, so ['__proto__'] is an own property here too.
        const want: ParseStats = {
          records: 6,
          errors: 0,
          blank: 0,
          byLevel: { ['__proto__']: 1, constructor: 1, x: 1, y: 1 },
          byService: { [k64]: 1, ['__proto__']: 1, constructor: 1 },
          fields: {
            level: 5,
            service: 3,
            [k64]: 1,
            ['__proto__']: 1,
            constructor: 1,
            ...Object.fromEntries(f.map((key) => [key, 1])),
            b: 1,
          },
          other: { byLevel: 1, byService: 0, fields: 4 },
        };
        expect(run.last.stats).toEqual(want);
        for (const map of CAPPED)
          for (const key of ['__proto__', 'constructor'])
            expect(Object.hasOwn(run.last.stats[map], key), `${map} ${key}`).toBe(true);
      });

      it('measures keys in UTF-16 code units, after unescaping', async () => {
        // 62 characters and a surrogate pair: 64 units, 63 code points, 66 UTF-8 bytes. Kept.
        const pair = `${'x'.repeat(62)}🚀`;
        // One unit more: 65 units but 64 code points. Never kept.
        const over = `${pair}y`;
        // 64 \u0061 escapes: 384 characters as written, 64 units once unescaped. Kept.
        const escaped = '\\u0061'.repeat(STATS_MAX_KEY_LENGTH);
        const a64 = 'a'.repeat(STATS_MAX_KEY_LENGTH);
        const text = [
          `{"${pair}":1,"${over}":1,"${escaped}":1,"level":"${pair}","service":"${escaped}"}`,
          `{"level":"${over}","service":"${over}"}`,
          `{"level":"${escaped}","service":"${pair}"}`,
        ].join('\n');
        const engine = create();
        await engine.open(fileOf('lengths', text));
        const run = await runToDone(engine);
        expect(run.last.stats).toEqual({
          records: 3,
          errors: 0,
          blank: 0,
          byLevel: { [pair]: 1, [a64]: 1 },
          byService: { [a64]: 1, [pair]: 1 },
          fields: { [pair]: 1, [a64]: 1, level: 3, service: 3 },
          other: { byLevel: 1, byService: 1, fields: 1 },
        } satisfies ParseStats);
      });

      describe('past the memory cap', () => {
        // 50 records of 17 or 18 bytes, about 900 in all, against a cap of 200.
        const ids = Array.from({ length: 50 }, (_, i) => `{"id":"id-${i}"}`);
        const many = fileOf('many', `${ids.join('\n')}\n`);
        const count = { count: { fn: 'count' as const } };

        it.each<[string, QueryPlan]>([
          ['every record', {}],
          ['a map', { map: ['id'] }],
          ['a group per record', { groupBy: ['id'], aggregate: count }],
        ])('drops the output of %s and says why, while the rest goes on', async (_, over) => {
          const engine = withMemoryCap(200);
          engine.query(over);
          await engine.open(many);
          const run = await runToDone(engine);
          expect(run.last.stats.records).toBe(50);
          expect(await engine.page({ of: 'output', from: 0, count: 10 })).toEqual({
            of: 'output',
            from: 0,
            lines: [],
            cut: [],
            total: 0,
            unavailable: 'over_memory_cap',
          });
          expect(await readAll(engine, 'input')).toEqual(ids);

          // A plan whose output fits starts it again, with no reason given.
          engine.query({ filter: [{ field: 'id', eq: 'id-7' }] });
          await runToDone(engine);
          const page = await engine.page({ of: 'output', from: 0, count: 10 });
          expect(page).toEqual({
            of: 'output',
            from: 0,
            lines: ['{"id":"id-7"}'],
            cut: [],
            total: 1,
          });
          expect(page).not.toHaveProperty('unavailable');
        });

        it('keeps a count with no groupBy, which is one line', async () => {
          const engine = withMemoryCap(200);
          engine.query({ aggregate: count });
          await engine.open(many);
          await runToDone(engine);
          expect(await engine.page({ of: 'output', from: 0, count: 10 })).toEqual({
            of: 'output',
            from: 0,
            lines: ['{"count":50}'],
            cut: [],
            total: 1,
          });
        });
      });

      it('starts again on a second open', async () => {
        const engine = create();
        await engine.open(fileOf('tail', '{"a":1}\n{"a":2}'));
        await runToDone(engine);
        await engine.open(fileOf('small', SMALL_TEXT));
        const run = await runToDone(engine);
        expect(run.last.stats).toEqual(SMALL_STATS);
        expect(await readAll(engine, 'input')).toEqual(SMALL_INPUT);
      });
    });

    for (const fixture of FIXTURES) {
      describe(`the ${fixture.name} fixture`, () => {
        const want = expected[fixture.name];
        let bytes = new Uint8Array(0);
        let lines: string[] = [];
        const file = (): EngineInput => fileOf(fixture.name, bytes);

        beforeAll(async () => {
          if (!want)
            throw new Error(`expected.json has no ${fixture.name}: run pnpm fixtures:expected`);
          bytes = generate(fixture);
          // The generator must give the bytes the expected results were written for.
          expect(await sha256(bytes)).toBe(want.sha256);
          lines = splitLines(bytes);
        });

        it('parses it in slices, with the expected stats and errors', async () => {
          const engine = create();
          await engine.open(file());
          let lastLines = 0;
          // A 1 MB file takes only a few slices of the default length, too
          // few for a median: one stall on the runner could move it. So it
          // is parsed in 1 ms slices, the shortest the contract allows. The
          // 10 MB file is parsed with no options, as the app calls `parse`,
          // so the default length is timed too.
          const asked = fixture.bytes <= 1_000_000 ? { sliceMs: 1 } : undefined;
          const run = await runToDone(
            engine,
            (step) => {
              expect(step.progress.lines).toBeGreaterThanOrEqual(lastLines);
              lastLines = step.progress.lines;
            },
            asked,
          );
          expect(run.last.stats).toEqual(want?.stats);
          expectWithinCap(run.last.stats);
          expect(run.errors).toEqual(want?.errors);
          expect(run.last.progress).toMatchObject({
            bytes: want?.bytes,
            lines: want?.lines,
            reparsedBytes: 0,
          });
          expect(run.last.checkpoint).toMatchObject({
            id: fixture.name,
            offset: want?.bytes,
            line: want?.lines,
          });
          // Decision 26: no slice much past the length asked for, 10 ms at most.
          // One read of at most 1 MB or one line may run over, and CI machines
          // are noisy, so the median is held to 5 ms over and the longest only loosely.
          expect(run.steps).toBeGreaterThan(1);
          expect(median(run.durations)).toBeLessThanOrEqual((asked?.sliceMs ?? MAX_SLICE_MS) + 5);
          expect(Math.max(...run.durations)).toBeLessThan(250);
        });

        if (fixture.wide) {
          // The 1 ms run above passes an engine whose slices run over in
          // proportion to their length. One parse gives too few default
          // slices for a median, so five are pooled.
          it('keeps to the default slice on its many keys', async () => {
            const durations: number[] = [];
            for (let parse = 0; parse < 5; parse += 1) {
              const engine = create();
              await engine.open(file());
              durations.push(...(await runToDone(engine)).durations);
              await engine.close();
            }
            expect(median(durations)).toBeLessThanOrEqual(MAX_SLICE_MS + 5);
          });
        }

        it('reports the input bytes its output is made from, again from the start for a new plan', async () => {
          // For each line: where it ends in the file, and how many lines up
          // to it match `errors`, so a step's output total can be checked
          // against the records before its `outputBytes`.
          const errorsPlan = plan('errors');
          const ends: number[] = [];
          const matched: number[] = [];
          let start = 0;
          let count = 0;
          for (const text of lines) {
            const end = bytes.indexOf(0x0a, start);
            const at = end === -1 ? bytes.length : end + 1;
            let value: unknown;
            try {
              value = JSON.parse(text);
            } catch {
              value = undefined;
            }
            if (isJsonObject(value) && matches(value, errorsPlan)) count += 1;
            ends.push(at);
            matched.push(count);
            start = at;
          }
          /** Lines matching the plan that end at or before `offset`. */
          const matchedBefore = (offset: number): number => {
            let lo = -1;
            let hi = ends.length - 1;
            while (lo < hi) {
              const mid = Math.ceil((lo + hi) / 2);
              if ((ends[mid] ?? Infinity) <= offset) lo = mid;
              else hi = mid - 1;
            }
            return lo < 0 ? 0 : (matched[lo] ?? 0);
          };

          const engine = create();
          await engine.open(file());
          const first = await runToDone(engine);
          expect(first.last.progress.outputBytes).toBe(want?.bytes);

          // A plan set after the parse: the output is made again from the start.
          engine.query(errorsPlan);
          let last = 0;
          const run = await runToDone(engine, async (step) => {
            const { outputBytes } = step.progress;
            expect(outputBytes).toBeGreaterThanOrEqual(last);
            expect(outputBytes).toBeLessThanOrEqual(step.progress.bytes);
            last = outputBytes;
            const { total } = await engine.page({ of: 'output', from: 0, count: 1 });
            expect(total).toBe(matchedBefore(outputBytes));
          });
          expect(run.last.progress.outputBytes).toBe(want?.bytes);

          // And during a parse, with the plan changed partway.
          await engine.open(file());
          engine.query(plan('all'));
          await engine.parse({ sliceMs: 1 });
          engine.query(errorsPlan);
          last = 0;
          await runToDone(engine, async (step) => {
            const { outputBytes } = step.progress;
            expect(outputBytes).toBeGreaterThanOrEqual(last);
            expect(outputBytes).toBeLessThanOrEqual(step.progress.bytes);
            last = outputBytes;
            const { total } = await engine.page({ of: 'output', from: 0, count: 1 });
            expect(total).toBe(matchedBefore(outputBytes));
          });
          expect(last).toBe(want?.bytes);
        });

        it('pages the input while it parses', async () => {
          const engine = create();
          await engine.open(file());
          await runToDone(engine, async (step, index) => {
            const page = await engine.page({
              of: 'input',
              from: (index * 7919) % Math.max(1, step.progress.lines),
              count: 500,
            });
            expect(page.total).toBe(step.progress.lines);
            expect(page.lines).toEqual(lines.slice(page.from, page.from + page.lines.length));
          });
          const all = await readAll(engine, 'input');
          expect(all.length).toBe(want?.lines);
          expect(await sha256(all.join('\n'))).toBe(want?.inputSha256);
        });

        it.each(Object.keys(PLANS))('outputs plan %s, set after the parse', async (planName) => {
          const engine = create();
          await engine.open(file());
          await runToDone(engine);
          engine.query(plan(planName));
          await runToDone(engine);
          const output = await readAll(engine, 'output');
          expect({ total: output.length, head: output.slice(0, 3) }).toEqual({
            total: want?.outputs[planName]?.total,
            head: want?.outputs[planName]?.head,
          });
          expect(await sha256(output.join('\n'))).toBe(want?.outputs[planName]?.sha256);
        });

        it('outputs a plan set before the file opens, and one changed mid-parse', async () => {
          const engine = create();
          engine.query(plan('error-fields'));
          await engine.open(file());
          await runToDone(engine);
          expect(await sha256((await readAll(engine, 'output')).join('\n'))).toBe(
            want?.outputs['error-fields']?.sha256,
          );

          await engine.open(file());
          await engine.parse();
          engine.query(plan('count-by-level-service'));
          await runToDone(engine);
          expect(await sha256((await readAll(engine, 'output')).join('\n'))).toBe(
            want?.outputs['count-by-level-service']?.sha256,
          );
        });

        /** Parses until a quarter of the file is done (1 ms slices, so even 1 MB stops partway), then stops. */
        async function crashPartway(
          engine: Engine,
        ): Promise<{ checkpoint: Checkpoint; errors: ParseError[] }> {
          const errors: ParseError[] = [];
          for (;;) {
            const step = await engine.parse({ sliceMs: 1 });
            errors.push(...step.errors);
            if (step.done || step.progress.bytes >= (want?.bytes ?? 0) / 4)
              return { checkpoint: step.checkpoint, errors };
          }
        }

        it('resumes from a checkpoint after a crash', async () => {
          const first = create();
          await first.open(file());
          const crash = await crashPartway(first);
          const { checkpoint } = crash;
          const { line } = checkpoint;
          expect(checkpoint.offset).toBeGreaterThan(0);
          expect(checkpoint.offset).toBeLessThan(want?.bytes ?? 0);
          expectWithinCap(checkpoint.stats);
          // A wide file crashes after every map is full, so the resume carries on past the cap.
          if (fixture.wide)
            for (const map of CAPPED) {
              expect(Object.keys(checkpoint.stats[map]).length, map).toBe(STATS_MAX_KEYS);
              expect(checkpoint.stats.other[map], map).toBeGreaterThan(0);
            }

          // The restarted engine is a new one: nothing carries over but the
          // checkpoint, as when the isolate is restarted (decision 27).
          const second = create();
          second.query(plan('count-by-service'));
          await second.open(file(), checkpoint);
          const run = await resumeToDone(second, checkpoint);
          expect(run.last.stats).toEqual(want?.stats);
          expect(run.last.progress).toMatchObject({ bytes: want?.bytes, lines: want?.lines });
          expect(run.errors).toEqual(want?.errors.filter((e) => e.line > line));
          expect([...crash.errors.filter((e) => e.line <= line), ...run.errors]).toEqual(
            want?.errors,
          );
          expect(await sha256((await readAll(second, 'input')).join('\n'))).toBe(want?.inputSha256);
          expect(await sha256((await readAll(second, 'output')).join('\n'))).toBe(
            want?.outputs['count-by-service']?.sha256,
          );
        });

        it('resumes after two crashes in a row, counting nothing twice', async () => {
          const first = create();
          await first.open(file());
          const crash = await crashPartway(first);

          // The second crash comes on the first step after the resume, before
          // the engine is back at the first checkpoint's line.
          const second = create();
          await second.open(file(), crash.checkpoint);
          const step = await second.parse({ sliceMs: 1 });
          expect(step.checkpoint.offset).toBeGreaterThanOrEqual(crash.checkpoint.offset);
          expect(step.checkpoint.line).toBeGreaterThanOrEqual(crash.checkpoint.line);

          const third = create();
          third.query(plan('count-by-level-service'));
          await third.open(file(), step.checkpoint);
          const run = await resumeToDone(third, step.checkpoint);
          expect(run.last.stats).toEqual(want?.stats);
          const line = step.checkpoint.line;
          const reported = [...crash.errors, ...step.errors].filter((e) => e.line <= line);
          expect([...reported, ...run.errors]).toEqual(want?.errors);
          expect(await sha256((await readAll(third, 'output')).join('\n'))).toBe(
            want?.outputs['count-by-level-service']?.sha256,
          );
        });
      });
    }
  });
}
