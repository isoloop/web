// The parse loop with no bus (decisions 8 and 68), as the native builds run
// it: the same stamping the Isoloop build publishes, and the same over
// `postMessage` in a worker (`serveEngine` and `engineClient`).
import { BLOCK_MS, busy, ERRORS_PER_FILE, type Progress } from 'editor-contracts';
import {
  engineClient,
  type EngineCall,
  type EngineEvent,
  type EnginePort,
  type EngineState,
} from 'editor-contracts/engine-port';
import { describe, expect, it, vi } from 'vitest';
import type { Expected } from '../contract/fixtures/expected.ts';
import expectedJson from '../contract/fixtures/expected.json';
import { FIXTURES, generate } from '../contract/fixtures/generate.ts';
import { PLANS } from '../contract/fixtures/plans.ts';
import type { Engine, Page, ParseStep } from '../contract/engine.ts';
import type { QueryPlan } from '../contract/plan.ts';
import { createMemoryOutput, OutputLostError } from '../ts/output.ts';
import { createTsEngine } from '../ts/ts-engine.ts';
import { driveEngine, EMPTY_PROGRESS, type DriverState } from './drive.ts';
import { serveEngine } from './serve.ts';

// The block control's busy loop, counted instead of run: 3 s a call.
vi.mock('editor-contracts/values', async (importOriginal) => ({
  ...(await importOriginal<typeof import('editor-contracts/values')>()),
  busy: vi.fn(),
}));

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- our own file, written by write-expected.ts
const want = (expectedJson as Expected)['10mb'] ?? expect.fail('no 10mb in expected.json');
const fixture = FIXTURES.find((f) => f.name === '10mb') ?? expect.fail('no 10mb fixture');
const bytes = generate(fixture);
const opened = { id: 'f1', name: '10mb.ndjson', size: 1, file: new Blob([bytes]) };

/** Drives a TypeScript engine with output in memory, keeping every state and stop. */
function drive(engine: Engine = createTsEngine()) {
  const states: DriverState[] = [];
  const blocked: unknown[] = [];
  const driver = driveEngine({
    engine,
    publishEveryMs: 0,
    onState: (state) => {
      states.push(state);
    },
    onBlocked: (progress) => blocked.push(progress),
  });
  const done = () => vi.waitFor(() => expect(states.at(-1)?.done).toBe(true), { timeout: 20_000 });
  return { driver, states, blocked, done };
}

/** What a store's calls fail with once its writer worker is gone. */
const gone = (): Error => new OutputLostError('the output writer ended');

/** The slice made output of some of the file's lines. */
const someLines = (step: ParseStep): boolean => step.progress.outputBytes > 0;

describe('the parse loop with no bus', () => {
  it('stamps progress with the file’s id and size, the output’s count and the plan’s id', async () => {
    const { driver, states, done } = drive();
    driver.query(PLANS['count-by-service'] ?? expect.fail('no plan'), 'p1');
    driver.open(opened);
    await done();
    const last = states.at(-1) ?? expect.fail('no state');
    // The blob's own size, not the one the opener wrote (decision 86).
    expect(last.progress).toMatchObject({
      id: 'f1',
      size: bytes.length,
      planId: 'p1',
      bytes: bytes.length,
      outputBytes: bytes.length,
    });
    expect(last.progress.outputLines).toBe(want.outputs['count-by-service']?.total);
    expect(last.checkpoint.offset).toBe(bytes.length);
    expect(states.every((s) => s.progress.id === 'f1' && s.progress.planId === 'p1')).toBe(true);
    await driver.stop();
  });

  it('sends each error with the file’s id, and only the file’s first ERRORS_PER_FILE', async () => {
    const { driver, states, done } = drive();
    driver.open(opened);
    await done();
    const errors = states.flatMap((s) => s.errors);
    expect(want.errors.length).toBeGreaterThan(ERRORS_PER_FILE);
    expect(errors).toEqual(
      want.errors.slice(0, ERRORS_PER_FILE).map(({ line, reason }) => ({ line, reason, id: 'f1' })),
    );
    expect(states.at(-1)?.stats.errors).toBe(want.errors.length);
    await driver.stop();
  });

  it('answers pages of the open file, and empty ones before a file is open', async () => {
    const { driver, done } = drive();
    expect(await driver.page({ of: 'input', from: 0, count: 2 })).toMatchObject({
      lines: [],
      total: 0,
    });
    driver.open(opened);
    await done();
    const page = await driver.page({ of: 'input', from: 0, count: 2 });
    expect(page.lines).toHaveLength(2);
    expect(page.total).toBe(want.lines);
    await driver.stop();
  });

  it('says why the parse stopped, with the file’s id, and holds a plan until the next open', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const engine = createTsEngine();
    const parse = vi
      .spyOn(engine, 'parse')
      .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
    const { driver, blocked, states } = drive(engine);
    driver.open(opened);
    await vi.waitFor(() => expect(blocked).toHaveLength(1));
    expect(blocked[0]).toMatchObject({ id: 'f1', size: bytes.length, blocked: 'no_space' });
    expect(driver.halted).toBe(true);
    driver.query(PLANS['count'] ?? expect.fail('no plan'), 'p2');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(states).toEqual([]);
    expect(parse).toHaveBeenCalledOnce();
    // The next open applies the held plan.
    driver.open({ ...opened, id: 'f2' });
    await vi.waitFor(() => expect(states.at(-1)?.done).toBe(true), { timeout: 20_000 });
    expect(states.at(-1)?.progress).toMatchObject({ id: 'f2', planId: 'p2', outputLines: 1 });
    await driver.stop();
    error.mockRestore();
  });

  it('has no output to page when a plan’s first slice fails, and keeps a count made before a stop', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const engine = createTsEngine();
    const { driver, blocked, done } = drive(engine);
    const count = PLANS['count'] ?? expect.fail('no plan');
    const output = () => driver.page({ of: 'output', from: 0, count: 2 });
    driver.query(count, 'p1');
    driver.open(opened);
    await done();
    const counted = await output();
    expect(counted).toMatchObject({ lines: want.outputs['count']?.head, total: 1 });

    // Stopped with the count made: it stays.
    driver.crash();
    await vi.waitFor(() => expect(blocked).toHaveLength(1));
    expect(await output()).toEqual(counted);

    // Stopped before the file's first slice, the plan's count was never made.
    vi.spyOn(engine, 'parse').mockRejectedValueOnce(new Error('the file changed'));
    driver.open({ ...opened, id: 'f2' });
    await vi.waitFor(() => expect(blocked).toHaveLength(2));
    expect(await output()).toEqual({ of: 'output', from: 0, lines: [], cut: [], total: 0 });
    await driver.stop();
    error.mockRestore();
  });

  it('still has a whole count once its output is lost, until the next plan meets the loss (isoloop/web#520)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // As a writer worker that is gone: every call to its store fails.
    let lost = false;
    const { driver, states, blocked, done } = drive(
      createTsEngine({
        openOutput: async () => {
          const store = createMemoryOutput();
          return {
            get total() {
              return store.total;
            },
            get full() {
              return store.full;
            },
            append: (lines) => (lost ? Promise.reject(gone()) : store.append(lines)),
            page: (from, n) => (lost ? Promise.reject(gone()) : store.page(from, n)),
            clear: () => (lost ? Promise.reject(gone()) : store.clear()),
            close: () => store.close(),
          };
        },
      }),
    );
    const output = () => driver.page({ of: 'output', from: 0, count: 2 });
    driver.query(PLANS['count'] ?? expect.fail('no plan'), 'p1');
    driver.open(opened);
    await done();
    const last = states.at(-1)?.progress;
    // An aggregate's lines aren't in the store, so they outlive it.
    lost = true;
    expect(await output()).toMatchObject({ lines: want.outputs['count']?.head, total: 1 });
    expect(blocked).toEqual([]);

    // The next plan's first slice stops on the loss: the record still names the
    // whole count, and the engine has no output to give, with no code.
    driver.query(PLANS['count-by-service'] ?? expect.fail('no plan'), 'p2');
    await vi.waitFor(() => expect(blocked).toHaveLength(1));
    expect(blocked[0]).toEqual({ ...last, blocked: 'failed' });
    expect(await output()).toEqual({ of: 'output', from: 0, lines: [], cut: [], total: 0 });
    await driver.stop();
    error.mockRestore();
  });

  describe('when the parse stops partway through a plan (isoloop/web#508)', () => {
    const LINES = 60_000;
    const text = Array.from({ length: LINES }, (_, i) => `{"n":${i + 1},"g":${i % 3}}\n`).join('');
    const file = { id: 'f1', name: 'x.ndjson', size: 1, file: new Blob([text]) };
    const count: QueryPlan = { aggregate: { count: { fn: 'count' } } };
    const ask = { of: 'output' as const, from: 0, count: 5 };
    const incomplete = {
      of: 'output',
      from: 0,
      lines: [],
      cut: [],
      total: 0,
      unavailable: 'incomplete_aggregate',
    };

    /**
     * `file` parsed whole, then `plan` applied. The slice after the plan's
     * first one that `stopAfter` picks fails, as when the file changes on
     * disk. Slices are at most 1 ms, so the plan takes many.
     */
    const stopUnder = async (
      plan: QueryPlan,
      {
        stopAfter,
        engine = createTsEngine(),
      }: { stopAfter: (step: ParseStep) => boolean; engine?: Engine },
    ) => {
      const parse = engine.parse.bind(engine);
      let armed = false;
      let failing = false;
      engine.parse = async () => {
        if (failing) {
          armed = false;
          failing = false;
          throw new DOMException('the file changed', 'NotReadableError');
        }
        const step = await parse({ sliceMs: 1 });
        failing = armed && stopAfter(step);
        return step;
      };
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const driven = drive(engine);
      driven.driver.open(file);
      await driven.done();
      armed = true;
      driven.driver.query(plan, 'p1');
      await vi.waitFor(() => expect(driven.blocked).toHaveLength(1), { timeout: 20_000 });
      error.mockRestore();
      const last = driven.states.at(-1) ?? expect.fail('no state');
      expect(last).toMatchObject({ done: false, progress: { planId: 'p1' } });
      return { ...driven, engine, last };
    };

    it.each<[string, QueryPlan, number]>([
      ['a count', count, 1],
      ['a count by a field', { ...count, groupBy: ['g'] }, 3],
    ])('has no output lines for %s, and says why', async (_what, plan, total) => {
      const { driver, engine, last, done } = await stopUnder(plan, { stopAfter: someLines });
      // What the engine holds is a count of part of the file.
      expect(last.progress.outputBytes).toBeLessThan(last.progress.bytes);
      expect((await engine.page(ask)).lines).not.toEqual([]);
      expect(await driver.page(ask)).toEqual(incomplete);
      expect(await driver.page({ ...ask, of: 'input' })).toMatchObject({ total: LINES });
      // Opened again, the file has the whole count.
      driver.open({ ...file, id: 'f2' });
      expect(await driver.page(ask)).toMatchObject({ lines: [], total: 0 });
      await done();
      const whole = await driver.page(ask);
      expect(whole.total).toBe(total);
      expect(whole.lines.join()).toContain(`"count":${LINES / total}`);
      expect(whole).not.toHaveProperty('unavailable');
      await driver.stop();
    });

    it('has no count of 0 when the first slice only emptied the old output', async () => {
      const engine = createTsEngine({
        openOutput: async () => {
          const store = createMemoryOutput();
          return {
            append: (lines) => store.append(lines),
            page: (from, n) => store.page(from, n),
            close: () => store.close(),
            get total() {
              return store.total;
            },
            get full() {
              return store.full;
            },
            async clear() {
              await new Promise((resolve) => setTimeout(resolve, 5));
              await store.clear();
            },
          };
        },
      });
      const { driver, last } = await stopUnder(count, { engine, stopAfter: () => true });
      expect(last.progress).toMatchObject({ outputBytes: 0, outputLines: 1 });
      expect((await engine.page(ask)).lines).toEqual(['{"count":0}']);
      expect(await driver.page(ask)).toEqual(incomplete);
      await driver.stop();
    });

    it('has none after a crash between two slices, or another tab’s hold', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const engine = createTsEngine();
      const parse = engine.parse.bind(engine);
      vi.spyOn(engine, 'parse').mockImplementation(() => parse({ sliceMs: 1 }));
      const { driver, blocked, states } = drive(engine);
      const counting = (id: string) =>
        vi.waitFor(
          () => {
            const last = states.at(-1);
            expect(last).toMatchObject({ done: false, progress: { id } });
            expect(last?.progress.outputBytes).toBeGreaterThan(0);
          },
          { interval: 1 },
        );
      driver.query(count, 'p1');
      driver.open(file);
      await counting('f1');
      // Nothing changes while the count runs (decision 41).
      expect((await driver.page(ask)).lines).toHaveLength(1);
      driver.crash();
      await vi.waitFor(() => expect(blocked).toHaveLength(1));
      expect(states.at(-1)?.done).toBe(false);
      expect(await driver.page(ask)).toEqual(incomplete);

      driver.open({ ...file, id: 'f2' });
      await counting('f2');
      vi.spyOn(engine, 'parse').mockRejectedValueOnce(
        new DOMException('held', 'NoModificationAllowedError'),
      );
      await vi.waitFor(() => expect(blocked).toHaveLength(2));
      expect(blocked[1]).toMatchObject({ blocked: 'open_elsewhere' });
      expect(await driver.page(ask)).toEqual(incomplete);

      // A file that can't be read has no count of its own, and not the last one's code.
      driver.open({ id: 'f3', name: 'gone.ndjson', size: 1, path: '/' });
      await vi.waitFor(() => expect(blocked).toHaveLength(3));
      expect(await driver.page(ask)).toEqual({
        of: 'output',
        from: 0,
        lines: [],
        cut: [],
        total: 0,
      });
      await driver.stop();
      error.mockRestore();
    });

    it('has none when the record of the stop still names the plan before', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const engine = createTsEngine();
      const states: DriverState[] = [];
      const blocked: unknown[] = [];
      const driver = driveEngine({
        engine,
        // Only a whole output's state goes out.
        publishEveryMs: 600_000,
        onState: (state) => void states.push(state),
        onBlocked: (progress) => blocked.push(progress),
      });
      driver.query({ filter: [] }, 'p1');
      driver.open(file);
      await vi.waitFor(() => expect(states.at(-1)?.done).toBe(true), { timeout: 20_000 });
      const sent = states.length;
      // The crash comes right behind the count's first slice.
      const parse = engine.parse.bind(engine);
      vi.spyOn(engine, 'parse').mockImplementationOnce(() => {
        driver.crash();
        return parse({ sliceMs: 1 });
      });
      driver.query(count, 'p2');
      await vi.waitFor(() => expect(blocked).toHaveLength(1));
      expect(states).toHaveLength(sent);
      expect(blocked[0]).toMatchObject({ planId: 'p1', outputLines: LINES, blocked: 'failed' });
      expect(await driver.page(ask)).toEqual(incomplete);
      await driver.stop();
      error.mockRestore();
    });

    it('names the plan before, with its aggregate, when the next plan’s first slice fails', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const engine = createTsEngine();
      const { driver, states, blocked, done } = drive(engine);
      driver.query(count, 'p1');
      driver.open(file);
      await done();
      expect(states.every((s) => s.progress.aggregate === true)).toBe(true);
      vi.spyOn(engine, 'parse').mockRejectedValueOnce(new Error('the writer is gone'));
      driver.query({ filter: [] }, 'p2');
      await vi.waitFor(() => expect(blocked).toHaveLength(1));
      // The reader has p1's lines, and p2 made none: no code comes with the page.
      expect(blocked[0]).toMatchObject({ planId: 'p1', aggregate: true, blocked: 'failed' });
      expect(await driver.page(ask)).toEqual({
        of: 'output',
        from: 0,
        lines: [],
        cut: [],
        total: 0,
      });
      // The next open runs p2, whose records say no aggregate.
      driver.open({ ...file, id: 'f2' });
      await vi.waitFor(() => expect(states.at(-1)?.progress.id).toBe('f2'));
      await done();
      expect(states.at(-1)?.progress).toMatchObject({ planId: 'p2', outputLines: LINES });
      expect(states.at(-1)?.progress).not.toHaveProperty('aggregate');
      await driver.stop();
      error.mockRestore();
    });

    it.each<[string, QueryPlan, object]>([
      ['a count', count, { planId: 'p1', aggregate: true }],
      ['a plain plan', { filter: [] }, { planId: 'p1' }],
    ])(
      'names the plan when an engine given %s and a file together can’t read the file',
      async (_what, plan, stamp) => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const blocked: unknown[] = [];
        const driver = driveEngine({
          engine: createTsEngine(),
          onState: () => {},
          onBlocked: (progress) => blocked.push(progress),
          readFile: () => Promise.reject(new DOMException('the file changed', 'NotReadableError')),
        });
        // As a page does with an engine it restarted: both at once.
        driver.query(plan, 'p1');
        driver.open(file);
        await vi.waitFor(() => expect(blocked).toHaveLength(1));
        expect(blocked[0]).toEqual({ ...EMPTY_PROGRESS, id: 'f1', ...stamp, blocked: 'failed' });
        await driver.stop();
        error.mockRestore();
      },
    );

    it('sends the state of a count its reader may have lines of before a third plan’s failed first slice stops it', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const engine = createTsEngine();
      const parse = engine.parse.bind(engine);
      const states: DriverState[] = [];
      const blocked: unknown[] = [];
      const driver = driveEngine({
        engine,
        // The count's first slice comes too soon after the last state to go out by itself.
        publishEveryMs: 600_000,
        onState: (state) => void states.push(state),
        onBlocked: (progress) => blocked.push(progress),
      });
      driver.query({ filter: [] }, 'p1');
      driver.open(file);
      await vi.waitFor(() => expect(states.at(-1)?.done).toBe(true), { timeout: 20_000 });
      const sent = states.length;
      let page: Promise<Page> | undefined;
      vi.spyOn(engine, 'parse')
        .mockImplementationOnce(() => {
          // Behind the count's first slice: a page, then the third plan.
          page = driver.page(ask);
          driver.query({ filter: [] }, 'p3');
          return parse({ sliceMs: 1 });
        })
        .mockRejectedValueOnce(new Error('the writer is gone'));
      driver.query(count, 'p2');
      await vi.waitFor(() => expect(blocked).toHaveLength(1));
      // The page has the partial count, and no record had named its plan.
      expect((await page)?.lines).toHaveLength(1);
      expect(states).toHaveLength(sent + 1);
      expect(states.at(-1)).toMatchObject({
        done: false,
        progress: { planId: 'p2', aggregate: true, outputLines: 1 },
      });
      expect(blocked[0]).toMatchObject({ planId: 'p2', aggregate: true, outputLines: 1 });
      await driver.stop();
      error.mockRestore();
    });

    it('names the count its reader has when a publish fails with the next plan already applied (isoloop/web#435)', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const engine = createTsEngine();
      const parse = engine.parse.bind(engine);
      engine.parse = () => parse({ sliceMs: 1 });
      const blocked: Progress[] = [];
      let sent = 0;
      const driver = driveEngine({
        engine,
        publishEveryMs: 0,
        onState: async () => {
          sent += 1;
          if (sent < 3) return;
          driver.query({ filter: [] }, 'p2');
          await new Promise((resolve) => setTimeout(resolve, 20));
          throw new Error('the bus refused the publish');
        },
        onBlocked: (progress) => blocked.push(progress),
      });
      driver.query(count, 'p1');
      driver.open(file);
      await vi.waitFor(() => expect(blocked).toHaveLength(1));
      const [stop] = blocked;
      expect(stop).toMatchObject({ planId: 'p1', aggregate: true, outputLines: 1 });
      expect(stop?.outputBytes).toBeLessThan(stop?.size ?? 0);
      // What the engine answers is as before: p2 is applied, and made nothing.
      expect(await driver.page(ask)).toEqual({
        of: 'output',
        from: 0,
        lines: [],
        cut: [],
        total: 0,
      });
      await driver.stop();
      error.mockRestore();
    });

    it('keeps the lines of a plain plan', async () => {
      const { driver, last } = await stopUnder({ filter: [] }, { stopAfter: someLines });
      const page = await driver.page(ask);
      expect(page.lines).toEqual(text.split('\n', 5));
      expect(page.total).toBe(last.progress.outputLines);
      expect(page).not.toHaveProperty('unavailable');
      await driver.stop();
    });

    it('still says so when the groups were dropped over the memory cap', async () => {
      const { driver } = await stopUnder(
        { ...count, groupBy: ['n'] },
        { engine: createTsEngine({ memoryMaxBytes: 500 }), stopAfter: someLines },
      );
      expect(await driver.page(ask)).toMatchObject({ unavailable: 'over_memory_cap' });
      await driver.stop();
    });
  });

  it('stops with `failed` on a crash mid-parse, sends nothing after, and parses the next open', async () => {
    const events: string[] = [];
    const states: DriverState[] = [];
    const blocked: { blocked?: string; id?: string }[] = [];
    const driver = driveEngine({
      engine: createTsEngine(),
      publishEveryMs: 0,
      onState: (state) => {
        events.push('state');
        states.push(state);
      },
      onBlocked: (progress) => {
        events.push('blocked');
        blocked.push(progress);
      },
    });
    driver.open(opened);
    await vi.waitFor(() => expect(states.length).toBeGreaterThan(2));
    driver.crash();
    await vi.waitFor(() => expect(blocked).toHaveLength(1));
    expect(blocked[0]).toMatchObject({ id: 'f1', blocked: 'failed' });
    expect(driver.halted).toBe(true);
    // A slice queued ahead of the crash may send its state; nothing after the code does.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events.at(-1)).toBe('blocked');
    expect(states.at(-1)?.done).toBe(false);
    // Nothing restarts it; opening the file again parses it whole.
    driver.open({ ...opened, id: 'f2' });
    await vi.waitFor(() => expect(states.at(-1)?.done).toBe(true), { timeout: 20_000 });
    expect(states.at(-1)?.progress).toMatchObject({ id: 'f2', bytes: bytes.length });
    expect(driver.halted).toBe(false);
    await driver.stop();
  });

  it('sends no state for a slice queued behind a crash', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const engine = createTsEngine();
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const page = engine.page.bind(engine);
    // A page request the test holds, so the crash waits in the queue behind it.
    vi.spyOn(engine, 'page').mockImplementation(async (ask) => {
      if (ask.of === 'input' && ask.from === 7) await gate;
      return page(ask);
    });
    const events: string[] = [];
    let states = 0;
    const driver = driveEngine({
      engine,
      publishEveryMs: 0,
      onState: () => {
        events.push('state');
        states += 1;
        // Between two slices: the held request, then the crash behind it. The
        // loop queues its next slice behind both.
        if (states === 3) {
          void driver.page({ of: 'input', from: 7, count: 1 });
          driver.crash();
          setTimeout(() => release?.(), 20);
        }
      },
      onBlocked: () => events.push('blocked'),
    });
    driver.open(opened);
    await vi.waitFor(() => expect(events).toContain('blocked'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events.at(-1)).toBe('blocked');
    expect(events.filter((e) => e === 'state')).toHaveLength(3);
    await driver.stop();
    error.mockRestore();
  });

  it('starts no slice after a crash between two slices', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const engine = createTsEngine();
    const events: string[] = [];
    const parse = engine.parse.bind(engine);
    vi.spyOn(engine, 'parse').mockImplementation(() => {
      events.push('parse');
      return parse();
    });
    let states = 0;
    const driver = driveEngine({
      engine,
      publishEveryMs: 0,
      onState: () => {
        states += 1;
        if (states === 3) driver.crash();
      },
      onBlocked: () => events.push('blocked'),
    });
    driver.open(opened);
    await vi.waitFor(() => expect(events).toContain('blocked'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events.at(-1)).toBe('blocked');
    expect(events.filter((e) => e === 'parse')).toHaveLength(3);
    await driver.stop();
    error.mockRestore();
  });

  it('holds a plan queued right behind a crash', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const engine = createTsEngine();
    const query = vi.spyOn(engine, 'query');
    const { driver, blocked } = drive(engine);
    driver.crash();
    driver.query(PLANS['count'] ?? expect.fail('no plan'), 'p2');
    await vi.waitFor(() => expect(blocked).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(query).not.toHaveBeenCalled();
    await driver.stop();
    error.mockRestore();
  });

  it('reads as halted in a microtask queued right after a crash', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { driver } = drive();
    let seen: boolean | undefined;
    driver.crash();
    queueMicrotask(() => {
      seen = driver.halted;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(seen).toBe(true);
    await driver.stop();
    error.mockRestore();
  });

  it('stops with `failed` on a crash with no file open', async () => {
    const { driver, blocked } = drive();
    driver.crash();
    await vi.waitFor(() => expect(blocked).toHaveLength(1));
    expect(blocked[0]).toMatchObject({ bytes: 0, blocked: 'failed' });
    expect(blocked[0]).not.toHaveProperty('id');
    await driver.stop();
  });

  it('crashes nothing once stopped', async () => {
    const { driver, blocked } = drive();
    await driver.stop();
    driver.crash();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(blocked).toEqual([]);
  });

  it('blocks its thread for BLOCK_MS', async () => {
    vi.mocked(busy).mockClear();
    const { driver } = drive();
    driver.block();
    expect(busy).toHaveBeenCalledExactlyOnceWith(BLOCK_MS);
    await driver.stop();
  });

  it('opens a file from a checkpoint, and resumes from it', async () => {
    const first = drive();
    first.driver.open(opened);
    await first.done();
    const middle =
      first.states.find((s) => s.checkpoint.offset > bytes.length / 2)?.checkpoint ??
      expect.fail('no checkpoint past the middle');
    await first.driver.stop();
    const second = drive();
    second.driver.open(opened, middle);
    await second.done();
    expect(second.states[0]?.progress.bytes).toBeGreaterThanOrEqual(middle.offset);
    expect(second.states.flatMap((s) => s.errors).every((e) => e.line > middle.line)).toBe(true);
    await second.driver.stop();
  });
});

type ToPage = (e: { data: EngineEvent }) => void;

/** The page's side of a worker: `post` takes each call; `send` delivers an event, cloned. */
function pagePort(post: (call: EngineCall) => void) {
  const toPage = new Set<ToPage>();
  const onError = new Set<(e: { message?: string }) => void>();
  const port: EnginePort = {
    postMessage: post,
    addEventListener(type: 'message' | 'error', fn: ToPage | ((e: { message?: string }) => void)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the type names which listener it is
      if (type === 'message') toPage.add(fn as ToPage);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the type names which listener it is
      else onError.add(fn as (e: { message?: string }) => void);
    },
    terminate() {},
  };
  const send = (event: EngineEvent): void => {
    for (const fn of toPage) fn({ data: structuredClone(event) });
  };
  /** The worker's `error` event, as a script error or a failed load fires it. */
  const error = (e: { message?: string }): void => {
    for (const fn of onError) fn(e);
  };
  return { port, send, error };
}

/** `serveEngine` and `engineClient` joined in one thread, with structured clones, as a worker's messages are. */
function workerPair(listener: Parameters<typeof engineClient>[1]) {
  let take: ((call: EngineCall) => void) | undefined;
  const { port, send } = pagePort((call) => take?.(structuredClone(call)));
  const client = engineClient(port, listener);
  take = serveEngine(send, { publishEveryMs: 0 });
  return client;
}

describe('the engine in a worker of the page’s own (native + worker)', () => {
  it('says it started, sends each slice’s state in one message, and answers pages', async () => {
    const states: EngineState[] = [];
    const started = vi.fn();
    const client = workerPair({
      started,
      state: (s) => states.push(s),
      blocked: () => expect.fail('blocked'),
      failed: (m) => expect.fail(m),
    });
    expect(started).toHaveBeenCalledOnce();
    client.query(PLANS['all'] ?? expect.fail('no plan'), 'p1');
    client.open(opened);
    await vi.waitFor(() => expect(states.at(-1)?.done).toBe(true), { timeout: 20_000 });
    expect(states.at(-1)?.progress).toMatchObject({
      id: 'f1',
      size: bytes.length,
      planId: 'p1',
      outputLines: want.stats.records,
    });
    expect(states.flatMap((s) => s.errors)).toHaveLength(ERRORS_PER_FILE);
    const page = await client.page({ of: 'output', from: 0, count: 3 });
    expect(page).toMatchObject({ of: 'output', from: 0, total: want.stats.records });
    expect(page.lines).toHaveLength(3);
  });

  it('blocks the worker when the page asks', () => {
    vi.mocked(busy).mockClear();
    const client = workerPair({
      started: () => {},
      state: () => {},
      blocked: () => {},
      failed: (m) => expect.fail(m),
    });
    client.block();
    expect(busy).toHaveBeenCalledExactlyOnceWith(BLOCK_MS);
  });

  it('rejects waiting pages when the page ends the worker, without telling the page', async () => {
    const failed = vi.fn();
    const ended = vi.fn();
    const { port } = pagePort(() => {});
    const client = engineClient(
      { ...port, terminate: ended },
      {
        started: () => {},
        state: () => {},
        blocked: () => {},
        failed,
      },
    );
    const waiting = client.page({ of: 'input', from: 0, count: 1 });
    client.terminate();
    await expect(waiting).rejects.toThrow('ended');
    await expect(client.page({ of: 'input', from: 0, count: 1 })).rejects.toThrow('ended');
    expect(ended).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
  });

  it('fails waiting and new pages, and tells the page, when the engine remote didn’t load', async () => {
    const failed = vi.fn();
    const { port, send } = pagePort(() => {});
    const client = engineClient(port, {
      started: () => {},
      state: () => {},
      blocked: () => {},
      failed,
    });
    const waiting = client.page({ of: 'input', from: 0, count: 1 });
    send({ failed: { name: 'Error', message: 'no remote', dom: false } });
    await expect(waiting).rejects.toThrow('no remote');
    await expect(client.page({ of: 'input', from: 0, count: 1 })).rejects.toThrow('no remote');
    expect(failed).toHaveBeenCalledWith('no remote');
  });

  it.each([
    ['with its message', { message: 'boom' }, 'its worker failed: boom'],
    ['with no message', {}, 'its worker failed'],
    ['with an empty message', { message: '' }, 'its worker failed'],
  ])(
    'fails waiting pages, and tells the page, when its worker errors %s',
    async (_, event, why) => {
      const failed = vi.fn();
      const { port, error } = pagePort(() => {});
      const client = engineClient(port, {
        started: () => {},
        state: () => {},
        blocked: () => {},
        failed,
      });
      const waiting = client.page({ of: 'input', from: 0, count: 1 });
      error(event);
      await expect(waiting).rejects.toThrow(why);
      expect(failed).toHaveBeenCalledWith(why);
    },
  );
});
