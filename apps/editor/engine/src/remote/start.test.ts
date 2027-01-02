// The engine on a bus: decision 10's topics wired to the TypeScript engine,
// through a bus held in memory that keeps records as the editor's topics do.
import {
  BLOCK_MS,
  busy,
  CURRENT,
  ERRORS_PER_FILE,
  fileKeep,
  fileOpened,
  parseCheckpoint,
  parseErrors,
  parseProgress,
  parseStats,
  partBlock,
  query,
  resultsPage,
} from 'editor-contracts';
import type { EditorBus, RespondInfo } from 'editor-contracts/bus';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Checkpoint, Engine, Page, PageRequest, ParseError } from '../contract/engine.ts';
import type { Expected } from '../contract/fixtures/expected.ts';
import expectedJson from '../contract/fixtures/expected.json';
import { FIXTURES, generate, sha256 } from '../contract/fixtures/generate.ts';
import { PLANS } from '../contract/fixtures/plans.ts';
import type { QueryPlan } from '../contract/plan.ts';
import {
  createMemoryOutput,
  createOpfsOutput,
  HELD_RETRY_MS,
  HELD_TRIES,
  type SyncHandle,
} from '../ts/output.ts';
import { createTsEngine } from '../ts/ts-engine.ts';
import { EMPTY_PROGRESS } from './drive.ts';
import { firstErrors, startEngine, type KeepDirectory } from './start.ts';
import { fakeDirectory, fakeWriterPort, type FakeDirectory } from './writer.fake.ts';

// The block control's busy loop, counted instead of run: 3 s a call.
vi.mock('editor-contracts/values', async (importOriginal) => ({
  ...(await importOriginal<typeof import('editor-contracts/values')>()),
  busy: vi.fn(),
}));

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- our own file, written by write-expected.ts
const want = (expectedJson as Expected)['10mb'] ?? expect.fail('no 10mb in expected.json');
/** The errors the engine publishes for the 10 MB file: its first ERRORS_PER_FILE, of 147. */
const wantErrors = want.errors.slice(0, ERRORS_PER_FILE);
/** A parse step with `lines`' errors, `errors` of the file's so far. */
const errorStep = (errors: number, lines: number[]) => ({
  stats: { ...want.stats, errors },
  errors: lines.map((line): ParseError => ({ line, reason: 'invalid_json' })),
});
/** Lines `from` to `to`. */
const lineRange = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const fixture = FIXTURES.find((f) => f.name === '10mb') ?? expect.fail('no 10mb fixture');
const bytes = generate(fixture);
const opened = { id: 'f1', name: '10mb.ndjson', size: bytes.length, file: new Blob([bytes]) };

/** What a topic keeps for a subscriber from `earliest`, as the editor's contracts say. */
const KEEP: Record<string, 'last' | 'per-key' | 'all'> = {
  [fileOpened.name]: 'last',
  [query.name]: 'per-key',
  [parseCheckpoint.name]: 'per-key',
  [parseProgress.name]: 'last',
  [parseStats.name]: 'last',
};

/** A record as `subscribe` delivers it. */
type Record_ = Parameters<Parameters<EditorBus['subscribe']>[1]>[0];
/** A topic whose records' values are `T`, as the contracts type it. */
type Topic<T> = {
  readonly name: string;
  readonly schema: {
    readonly '~standard': { readonly types?: { readonly output: T } | undefined };
  };
};
type Sub = { fn: (r: Record_) => void | Promise<void>; late: number; onReset?: () => void };

/**
 * A bus in memory. `lateFor` delays a topic's delivery to new subscribers by
 * that many ms. A watch gets the kept value per key on a later task (or
 * after `watchLate` ms, once `watchLate` settles, or never), then each change. Each publish settles on
 * a later task, and `maxWaiting` is the most that were waiting at once: the
 * real bus refuses past 1,000.
 */
function memoryBus(
  lateFor: Record<string, number> = {},
  watchLate: number | 'never' | Promise<unknown> = 0,
) {
  let waiting = 0;
  let maxWaiting = 0;
  const logs = new Map<string, Record_[]>();
  const subs = new Map<string, Set<Sub>>();
  const responders = new Map<string, (value: unknown, info: RespondInfo) => unknown>();
  const watchers: ((name: string, value: unknown) => void)[] = [];
  const views = new Map<string, Set<(r: Record_) => void>>();
  let offset = 0;

  const kept = (name: string): Record_[] => {
    const log = logs.get(name) ?? [];
    const keep = KEEP[name] ?? 'all';
    if (keep === 'last') return log.slice(-1);
    if (keep === 'per-key') return [...new Map(log.map((r) => [r.key, r])).values()];
    return log;
  };

  const bus: EditorBus = {
    async publish(topic, value, opts) {
      const record: Record_ = {
        offset: (offset += 1),
        ts: 0,
        producer: 'engine',
        value: structuredClone(value),
        ...(opts?.key === undefined ? {} : { key: opts.key }),
      };
      logs.set(topic.name, [...(logs.get(topic.name) ?? []), record]);
      for (const watcher of watchers) watcher(topic.name, record.value);
      for (const view of views.get(topic.name) ?? []) view(record);
      for (const sub of subs.get(topic.name) ?? []) void sub.fn(record);
      waiting += 1;
      maxWaiting = Math.max(maxWaiting, waiting);
      await new Promise((resolve) => setTimeout(resolve, 0));
      waiting -= 1;
    },
    request: () => Promise.reject(new Error('the engine asks nothing')),
    subscribe(topic, fn, opts) {
      const sub: Sub = {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the records are the topic's
        fn: fn as Sub['fn'],
        late: lateFor[topic.name] ?? 0,
        ...(opts?.onReset && { onReset: opts.onReset }),
      };
      let on = true;
      const start = (): void => {
        if (!on) return;
        if (opts?.from === 'earliest') for (const r of kept(topic.name)) void sub.fn(r);
        subs.set(topic.name, new Set([...(subs.get(topic.name) ?? []), sub]));
      };
      if (sub.late > 0) setTimeout(start, sub.late);
      else start();
      return () => {
        on = false;
        subs.get(topic.name)?.delete(sub);
      };
    },
    watch(topic, onView, opts) {
      const keys = opts?.keys;
      const wanted = (key: string | null): boolean => !keys || keys.includes(key);
      const call = (changed: Set<string | null>): void => {
        const view = new Map<string | null, unknown>();
        for (const r of kept(topic.name))
          if (wanted(r.key ?? null)) view.set(r.key ?? null, r.value);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the topic's values
        void onView(view as Parameters<typeof onView>[0], changed);
      };
      const onRecord = (r: Record_): void => {
        if (wanted(r.key ?? null)) call(new Set([r.key ?? null]));
      };
      let on = true;
      const start = (): void => {
        if (!on) return;
        call(new Set(keys ?? []));
        views.set(topic.name, new Set([...(views.get(topic.name) ?? []), onRecord]));
      };
      if (watchLate instanceof Promise) void watchLate.then(start);
      else if (watchLate !== 'never') setTimeout(start, watchLate);
      return () => {
        on = false;
        views.get(topic.name)?.delete(onRecord);
      };
    },
    respond(topic, handler) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the handler takes the topic's value
      responders.set(topic.name, handler as (value: unknown, info: RespondInfo) => unknown);
      return () => responders.delete(topic.name);
    },
  };

  const values = <T>(topic: Topic<T>): T[] =>
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- published through the topic
    (logs.get(topic.name) ?? []).map((r) => r.value as T);

  const request = async (value: PageRequest): Promise<Page> => {
    const respond = responders.get(resultsPage.name);
    if (!respond) throw new Error('no responder');
    const signal = new AbortController().signal;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the responder's reply
    return (await respond(value, { id: 'r', from: 'editor', signal })) as Page;
  };

  /** Asks the responder on `topic`, as a request would. */
  const ask = async <T>(topic: { name: string }, value: unknown): Promise<T> => {
    const respond = responders.get(topic.name);
    if (!respond) throw new Error(`no responder on ${topic.name}`);
    const signal = new AbortController().signal;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the responder's reply
    return (await respond(value, { id: 'k', from: 'host', signal })) as T;
  };

  /** Calls `fn` with each record as it's published. */
  const onPublish = (fn: (name: string, value: unknown) => void): void => {
    watchers.push(fn);
  };

  /**
   * The bus worker crashes and comes back: its topics are empty, and each
   * subscription's `onReset` runs. `logs` and `values` start again.
   */
  const crash = (): void => {
    logs.clear();
    for (const all of subs.values()) for (const sub of all) sub.onReset?.();
  };

  return {
    bus,
    logs,
    crash,
    values,
    request,
    ask,
    onPublish,
    get maxWaiting() {
      return maxWaiting;
    },
  };
}

/** Errors as the contract has them, without the file id the wiring adds. */
const contractErrors = (errors: { id?: string; line: number; reason: ParseError['reason'] }[]) =>
  errors.map(({ id: _id, ...error }): ParseError => error);
const lastOf = <T>(items: T[]): T => items.at(-1) ?? expect.fail('nothing published');

/** The checkpoints in the order the bus took them, never going back (decision 45). */
const expectRising = (checkpoints: Checkpoint[]): void => {
  const offsets = checkpoints.map((c) => c.offset);
  expect(offsets).toEqual(offsets.toSorted((a, b) => a - b));
};

/** Stops the engine on the first checkpoint it publishes past `fraction` of the file, as a crash would. */
function crashPast(
  onPublish: (fn: (name: string, value: unknown) => void) => void,
  stop: () => void,
  fraction: number,
): Promise<Checkpoint> {
  return new Promise((resolve) => {
    let crashed = false;
    onPublish((name, value) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the checkpoint topic's value
      const checkpoint = value as Checkpoint;
      if (crashed || name !== parseCheckpoint.name || checkpoint.offset <= want.bytes * fraction)
        return;
      crashed = true;
      stop();
      resolve(checkpoint);
    });
  });
}

/** A run of the 10 MB file stopped past `fraction` of it: its last checkpoint and its errors. */
async function stoppedPast(fraction: number) {
  const first = memoryBus();
  const { stop } = startEngine(first.bus, { publishEveryMs: 0 });
  const crash = crashPast(first.onPublish, stop, fraction);
  await first.bus.publish(fileOpened, opened);
  const checkpoint = await crash;
  return { checkpoint, errors: contractErrors(first.values(parseErrors)) };
}

/** The TypeScript engine, counting its `open` calls. */
function countingOpens() {
  const counted = { opens: 0 };
  const create = (): Engine => {
    const engine = createTsEngine();
    return {
      ...engine,
      open: (input, from) => {
        counted.opens += 1;
        return engine.open(input, from);
      },
    };
  };
  return { counted, create };
}

const delayed =
  (ms: number) =>
  async (file: { file: Blob } | { path: string }): Promise<Blob> => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    if ('file' in file) return file.file;
    throw new Error('no path in these tests');
  };

/** A promise and the call that settles it. */
class Gate {
  open: () => void = () => {};
  readonly opened = new Promise<void>((resolve) => {
    this.open = resolve;
  });
}
const gate = (): Gate => new Gate();

/** For a wait on a parse: `vi.waitFor`'s own 1 s is short for one on a slow machine. */
const PARSE = { timeout: 20_000 };
/** Waits until the engine has published a checkpoint at the file's end. */
const parsed = (values: () => Checkpoint[]) =>
  vi.waitFor(() => expect(values().at(-1)?.offset).toBe(want.bytes), PARSE);

async function readAll(request: (r: PageRequest) => Promise<Page>, of: 'input' | 'output') {
  const lines: string[] = [];
  for (;;) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- a page at a time
    const page = await request({ of, from: lines.length, count: 1000 });
    lines.push(...page.lines);
    if (page.lines.length === 0 || lines.length >= page.total) return lines;
  }
}

/** The TypeScript engine with output in memory, whose appends after the third throw `fail()`. */
const failingAppends = (fail: () => Error) => () =>
  createTsEngine({
    openOutput: async () => {
      const store = createMemoryOutput();
      let appends = 0;
      return {
        ...store,
        get total() {
          return store.total;
        },
        get full() {
          return store.full;
        },
        append: (lines) => {
          appends += 1;
          return appends > 3 ? Promise.reject(fail()) : store.append(lines);
        },
      };
    },
  });

/**
 * The TypeScript engine with output in memory, counting its `parse` calls.
 * While `failing.on`, an output's appends after its third throw
 * `QuotaExceededError`; with `failing.gate`, the first that throws waits
 * for `release` first, after opening `inFlight`, so a test can act while
 * the slice that fails is still running.
 */
function quotaEngine(failing: {
  on: boolean;
  gate?: { inFlight: Gate; release: Gate } | undefined;
}) {
  const counted = { parses: 0 };
  const create = (): Engine => {
    const engine = createTsEngine({
      openOutput: async () => {
        const store = createMemoryOutput();
        let appends = 0;
        return {
          ...store,
          get total() {
            return store.total;
          },
          get full() {
            return store.full;
          },
          append: async (lines) => {
            appends += 1;
            if (!failing.on || appends <= 3) return store.append(lines);
            const gated = failing.gate;
            if (gated) {
              failing.gate = undefined;
              gated.inFlight.open();
              await gated.release.opened;
            }
            throw new DOMException('full', 'QuotaExceededError');
          },
        };
      },
    });
    return {
      ...engine,
      parse: () => {
        counted.parses += 1;
        return engine.parse();
      },
    };
  };
  return { counted, create };
}

/** A `count` plan's one output line. */
const COUNT_LINE = /^\{"count":\d+\}$/;
/** A `count-by-service` plan's output line. */
const SERVICE_LINE = /^\{"service":.*"count":\d+\}$/;

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

/** The error opening a sync access handle gives while another tab holds the file. */
const taken = (): DOMException => new DOMException('taken', 'NoModificationAllowedError');

describe('startEngine', () => {
  it('publishes its first progress with no key, before any file', () => {
    const { bus, logs } = memoryBus();
    stops.push(startEngine(bus).stop);
    expect(logs.get(parseProgress.name)).toEqual([
      expect.objectContaining({
        value: { bytes: 0, lines: 0, outputBytes: 0, outputLines: 0, ms: 0, reparsedBytes: 0 },
      }),
    ]);
    expect(logs.get(parseProgress.name)?.[0]).not.toHaveProperty('key');
  });

  it('blocks on part.block naming the engine, from latest only (decisions 12 and 95)', async () => {
    vi.mocked(busy).mockClear();
    const { bus } = memoryBus();
    // From before this engine started, as before a restart: not read.
    await bus.publish(partBlock, { part: 'engine' });
    const engine = startEngine(bus);
    stops.push(engine.stop);
    await bus.publish(partBlock, { part: 'editor' });
    expect(busy).not.toHaveBeenCalled();
    await bus.publish(partBlock, { part: 'engine' });
    expect(busy).toHaveBeenCalledExactlyOnceWith(BLOCK_MS);
    engine.stop();
    await bus.publish(partBlock, { part: 'engine' });
    expect(busy).toHaveBeenCalledOnce();
  });

  it('publishes failed on the crash control, as an engine nothing supervises (decision 93)', async () => {
    const { bus, values } = memoryBus();
    const engine = startEngine(bus);
    stops.push(engine.stop);
    engine.crash();
    await vi.waitFor(() =>
      expect(values(parseProgress).at(-1)).toMatchObject({ bytes: 0, blocked: 'failed' }),
    );
    // No file was open: the record names none, so the editor says so (decision 85).
    expect(values(parseProgress).at(-1)).not.toHaveProperty('id');
  });

  it('answers a page asked for before any file with an empty one', async () => {
    const { bus, request } = memoryBus();
    stops.push(startEngine(bus).stop);
    expect(await request({ of: 'input', from: 0, count: 10 })).toEqual({
      of: 'input',
      from: 0,
      lines: [],
      cut: [],
      total: 0,
    });
  });

  it('keeps a step’s errors among the file’s first ERRORS_PER_FILE, counting from its stats', () => {
    // The file's errors 91 to 110: the first ten go out.
    expect(firstErrors(errorStep(110, lineRange(91, 110))).map((e) => e.line)).toEqual(
      lineRange(91, 100),
    );
    // A step that starts past them, as after a restart from a checkpoint past the 100th.
    expect(firstErrors(errorStep(130, lineRange(111, 130)))).toEqual([]);
    // All of a step within them.
    expect(firstErrors(errorStep(5, lineRange(1, 5)))).toHaveLength(5);
  });

  it('parses an opened file, publishing its stats, errors and checkpoint, and pages it', async () => {
    const { bus, values, logs, request } = memoryBus();
    stops.push(startEngine(bus).stop);
    await bus.publish(query, { ...PLANS['count-by-service'], planId: 'p1' }, { key: CURRENT });
    await bus.publish(fileOpened, opened);
    await parsed(() => values(parseCheckpoint));

    expect(lastOf(values(parseStats))).toEqual(want.stats);
    expect(contractErrors(values(parseErrors))).toEqual(wantErrors);
    // Each error names the file it's of.
    expect(values(parseErrors).every((e) => e.id === opened.id)).toBe(true);
    expect(lastOf(values(parseProgress))).toMatchObject({ bytes: want.bytes, lines: want.lines });
    // Every record after the start-up one carries the open file's id (decision 85).
    const [startUp, ...rest] = values(parseProgress);
    expect(startUp).not.toHaveProperty('id');
    expect(rest.length).toBeGreaterThan(0);
    expect(rest.every((p) => p.id === opened.id)).toBe(true);
    // And the size of the file as read (decision 86).
    expect(rest.every((p) => p.size === bytes.length)).toBe(true);
    expect(logs.get(parseCheckpoint.name)?.every((r) => r.key === CURRENT)).toBe(true);
    expect(logs.get(parseStats.name)?.every((r) => r.key === undefined)).toBe(true);

    const input = await readAll(request, 'input');
    expect(await sha256(input.join('\n'))).toBe(want.inputSha256);
    const output = await readAll(request, 'output');
    expect(await sha256(output.join('\n'))).toBe(want.outputs['count-by-service']?.sha256);
  });

  it("stamps each progress record with its plan's id and output, from 0 again for a new plan", async () => {
    const { bus, values, request } = memoryBus();
    stops.push(startEngine(bus).stop);
    await bus.publish(query, { ...PLANS['errors'], planId: 'p1' }, { key: CURRENT });
    await bus.publish(fileOpened, opened);
    await parsed(() => values(parseCheckpoint));
    const first = values(parseProgress).filter((p) => p.id === opened.id);
    expect(first.every((p) => p.planId === 'p1')).toBe(true);
    expect(lastOf(first)).toMatchObject({ outputBytes: want.bytes });
    const total = (await request({ of: 'output', from: 0, count: 1 })).total;
    expect(total).toBeGreaterThan(0);
    expect(lastOf(first).outputLines).toBe(total);
    // Within the plan, the pair only goes up.
    for (const [i, after] of first.entries()) {
      const before = first[i - 1];
      if (!before) continue;
      expect(after.outputBytes).toBeGreaterThanOrEqual(before.outputBytes);
      expect(after.outputLines).toBeGreaterThanOrEqual(before.outputLines);
    }

    // A plan after the parse: its records carry its id, and its output starts again.
    const seen = values(parseProgress).length;
    await bus.publish(query, { ...PLANS['all'], planId: 'p2' }, { key: CURRENT });
    await vi.waitFor(
      () =>
        expect(lastOf(values(parseProgress))).toMatchObject({
          planId: 'p2',
          outputBytes: want.bytes,
          outputLines: want.stats.records,
        }),
      PARSE,
    );
    const second = values(parseProgress).slice(seen);
    expect(second.every((p) => p.planId === 'p2')).toBe(true);
  });

  it('publishes the state at most every 100 ms during a parse, and once when done', async () => {
    const { bus, values } = memoryBus();
    stops.push(startEngine(bus).stop);
    const started = performance.now();
    await bus.publish(fileOpened, opened);
    await parsed(() => values(parseCheckpoint));
    const elapsed = performance.now() - started;
    expect(values(parseStats).length).toBeLessThanOrEqual(Math.ceil(elapsed / 100) + 2);
  });

  it('builds the output again for a new plan, and answers pages during the parse', async () => {
    const { bus, values, request } = memoryBus();
    stops.push(startEngine(bus).stop);
    await bus.publish(fileOpened, opened);
    await vi.waitFor(async () =>
      expect((await request({ of: 'input', from: 0, count: 1 })).total).toBeGreaterThan(0),
    );
    await bus.publish(query, { ...PLANS['errors'], planId: 'p2' }, { key: CURRENT });
    await parsed(() => values(parseCheckpoint));
    await vi.waitFor(async () => {
      const output = await readAll(request, 'output');
      expect(await sha256(output.join('\n'))).toBe(want.outputs['errors']?.sha256);
    });
  });

  it('rebuilds output when query arrives on the final parse.checkpoint', async () => {
    const fake = memoryBus();
    let sent = false;
    fake.onPublish((name, value) => {
      if (sent || name !== parseCheckpoint.name) return;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the checkpoint topic's value
      if ((value as Checkpoint).offset === want.bytes) {
        sent = true;
        void fake.bus.publish(
          query,
          { ...PLANS['count-by-service'], planId: 'p3' },
          { key: CURRENT },
        );
      }
    });
    stops.push(startEngine(fake.bus).stop);
    await fake.bus.publish(fileOpened, opened);
    await parsed(() => fake.values(parseCheckpoint));
    expect(sent).toBe(true);
    await vi.waitFor(
      async () => {
        const page = await fake.request({ of: 'output', from: 0, count: 100 });
        expect(page.total).toBeGreaterThan(0);
        expect(await sha256(page.lines.join('\n'))).toBe(want.outputs['count-by-service']?.sha256);
      },
      { timeout: 2_000 },
    );
  });

  it('resumes after a restart from the checkpoint on the bus, reporting no error twice', async () => {
    const { bus, values, onPublish } = memoryBus();
    const { stop } = startEngine(bus, { publishEveryMs: 0 });
    const crash = crashPast(onPublish, stop, 1 / 4);
    await bus.publish(fileOpened, opened);
    const crashedAt = await crash;
    expect(crashedAt.offset).toBeLessThan(want.bytes);
    const errorsBefore = contractErrors(values(parseErrors)).length;

    // A new engine on the same bus, as a restarted isolate gets.
    stops.push(startEngine(bus).stop);
    await parsed(() => values(parseCheckpoint));
    const after = values(parseCheckpoint).slice(values(parseCheckpoint).indexOf(crashedAt) + 1);
    for (const [i, checkpoint] of after.entries())
      expect(checkpoint.offset).toBeGreaterThanOrEqual((after[i - 1] ?? crashedAt).offset);
    expect(lastOf(values(parseStats))).toEqual(want.stats);
    // The first engine published some of the first ERRORS_PER_FILE errors, the
    // restarted one the rest of them and none after: the limit holds across the restart.
    expect(contractErrors(values(parseErrors))).toEqual(wantErrors);
    expect(errorsBefore).toBeGreaterThan(0);
    expect(errorsBefore).toBeLessThan(ERRORS_PER_FILE);
    const progress = lastOf(values(parseProgress));
    expect(progress.reparsedBytes).toBe(crashedAt.offset);
  });

  it('never moves the checkpoint back after two crashes in a row', async () => {
    const { bus, values, onPublish } = memoryBus();
    const first = startEngine(bus, { publishEveryMs: 0 });
    const crash = crashPast(onPublish, first.stop, 1 / 4);
    await bus.publish(fileOpened, opened);
    const crashedAt = await crash;
    expect(crashedAt.offset).toBeLessThan(want.bytes);
    const before = values(parseCheckpoint).length;

    // The restarted engine crashes too, on the first checkpoint it publishes.
    let stopSecond: (() => void) | undefined;
    let second: Checkpoint | undefined;
    onPublish((name, value) => {
      if (second || name !== parseCheckpoint.name || !stopSecond) return;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the checkpoint topic's value
      second = value as Checkpoint;
      stopSecond();
    });
    stopSecond = startEngine(bus, { publishEveryMs: 0 }).stop;
    await vi.waitFor(() => expect(second).toBeDefined());
    expect(second?.offset).toBeLessThan(want.bytes);

    // The third engine finishes the file.
    stops.push(startEngine(bus).stop);
    await parsed(() => values(parseCheckpoint));
    const all = values(parseCheckpoint);
    expect(all.length).toBeGreaterThan(before + 1);
    expectRising(all);
    expect(second?.offset).toBeGreaterThanOrEqual(crashedAt.offset);
    expect(lastOf(values(parseStats))).toEqual(want.stats);
    expect(contractErrors(values(parseErrors))).toEqual(wantErrors);
    expect(lastOf(values(parseProgress)).reparsedBytes).toBeGreaterThan(0);
  });

  it('reports no error twice after a crash between two publishes of the state', async () => {
    const { bus, values, onPublish } = memoryBus();
    // The default interval: errors are found every slice, the checkpoint goes out every 100 ms.
    const { stop } = startEngine(bus);
    let crashed = false;
    onPublish((name, value) => {
      if (crashed || name !== parseErrors.name) return;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the errors topic's value
      const { line } = value as ParseError;
      // An error past the last checkpoint on the bus: a crash now loses that checkpoint's lead.
      if (line <= (values(parseCheckpoint).at(-1)?.line ?? Infinity)) return;
      crashed = true;
      stop();
    });
    await bus.publish(fileOpened, opened);
    await vi.waitFor(() => expect(crashed).toBe(true));

    stops.push(startEngine(bus).stop);
    await parsed(() => values(parseCheckpoint));
    expect(contractErrors(values(parseErrors))).toEqual(wantErrors);
  });

  it("publishes only the first errors of a file of lines that aren't JSON", async () => {
    const fake = memoryBus();
    stops.push(startEngine(fake.bus).stop);
    // A plain-text log: every line an `invalid_json` error, thousands a slice.
    const lines = 20_000;
    const text = Array.from({ length: lines }, (_, i) => `line ${i + 1} of a plain-text log`);
    const file = new Blob([`${text.join('\n')}\n`]);
    await fake.bus.publish(fileOpened, { id: 'text', name: 'text.log', size: file.size, file });
    await vi.waitFor(() => expect(fake.values(parseCheckpoint).at(-1)?.offset).toBe(file.size), {
      timeout: 20_000,
    });
    expect(contractErrors(fake.values(parseErrors))).toEqual(
      Array.from({ length: ERRORS_PER_FILE }, (_, i) => ({ line: i + 1, reason: 'invalid_json' })),
    );
    // Stats count them all.
    expect(lastOf(fake.values(parseStats))).toMatchObject({ errors: lines });
    expect(fake.maxWaiting).toBeLessThan(1_000);
  });

  it('opens the file again from a checkpoint that arrives after it', async () => {
    const first = memoryBus();
    const { stop } = startEngine(first.bus, { publishEveryMs: 0 });
    const crash = crashPast(first.onPublish, stop, 1 / 2);
    await first.bus.publish(fileOpened, opened);
    const checkpoint = await crash;
    expect(checkpoint.offset).toBeLessThan(want.bytes);
    const errorsBefore: ParseError[] = contractErrors(first.values(parseErrors));

    // The same records, but the subscription's checkpoint comes 150 ms after
    // the file, past a whole publish interval.
    const second = memoryBus({ [parseCheckpoint.name]: 150 });
    await second.bus.publish(fileOpened, opened);
    await second.bus.publish(parseCheckpoint, checkpoint, { key: CURRENT });
    stops.push(startEngine(second.bus).stop);
    await parsed(() => second.values(parseCheckpoint));
    expect(lastOf(second.values(parseStats))).toEqual(want.stats);
    // The resumed parse's progress carries the same file's id (decision 85).
    expect(
      second
        .values(parseProgress)
        .slice(1)
        .every((p) => p.id === opened.id),
    ).toBe(true);
    // The checkpoint on the bus never goes back, and no error comes twice.
    expectRising(second.values(parseCheckpoint));
    expect([...errorsBefore, ...contractErrors(second.values(parseErrors))]).toEqual(wantErrors);
  });

  it('never moves the checkpoint back for one that arrives after a file of errors', async () => {
    // Thousands of errors a slice: none of them goes out before the late checkpoint.
    const lines = 40_000;
    const text = Array.from({ length: lines }, (_, i) => `line ${i + 1} of a plain-text log`);
    const file = new Blob([`${text.join('\n')}\n`]);
    const log = { id: 'text', name: 'text.log', size: file.size, file };
    const all = Array.from({ length: lines }, (_, i) => ({ line: i + 1, reason: 'invalid_json' }));

    const first = memoryBus();
    const { stop } = startEngine(first.bus, { publishEveryMs: 0 });
    const crash = new Promise<Checkpoint>((resolve) => {
      first.onPublish((name, value) => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the checkpoint topic's value
        const checkpoint = value as Checkpoint;
        if (name !== parseCheckpoint.name || checkpoint.offset <= file.size / 2) return;
        stop();
        resolve(checkpoint);
      });
    });
    await first.bus.publish(fileOpened, log);
    const checkpoint = await crash;
    const errorsBefore: ParseError[] = contractErrors(first.values(parseErrors));

    const second = memoryBus({ [parseCheckpoint.name]: 150 });
    await second.bus.publish(fileOpened, log);
    await second.bus.publish(parseCheckpoint, checkpoint, { key: CURRENT });
    stops.push(startEngine(second.bus).stop);
    await vi.waitFor(() => expect(second.values(parseCheckpoint).at(-1)?.offset).toBe(file.size), {
      timeout: 20_000,
    });
    expectRising(second.values(parseCheckpoint));
    expect([...errorsBefore, ...contractErrors(second.values(parseErrors))]).toEqual(
      all.slice(0, ERRORS_PER_FILE),
    );
  });

  describe('when another tab holds a file the engine must open', () => {
    it("says so on parse.progress when the output file can't be opened", async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(
        startEngine(bus, {
          createEngine: () =>
            createTsEngine({
              openOutput: () => Promise.reject(taken()),
            }),
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() =>
        expect(values(parseProgress).at(-1)).toEqual({
          id: opened.id,
          size: opened.size,
          bytes: 0,
          lines: 0,
          outputBytes: 0,
          outputLines: 0,
          ms: 0,
          reparsedBytes: 0,
          blocked: 'open_elsewhere',
        }),
      );
      error.mockRestore();
    });

    it('names the plan the output is under on the blocked record', async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(
        startEngine(bus, {
          createEngine: () => createTsEngine({ openOutput: () => Promise.reject(taken()) }),
        }).stop,
      );
      await bus.publish(query, { ...PLANS['errors'], planId: 'p1' }, { key: CURRENT });
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() =>
        expect(values(parseProgress).at(-1)).toMatchObject({
          id: opened.id,
          planId: 'p1',
          blocked: 'open_elsewhere',
        }),
      );
      error.mockRestore();
    });

    it('says so with the progress it had when a write is refused mid-parse', async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      let appends = 0;
      stops.push(
        startEngine(bus, {
          publishEveryMs: 0,
          createEngine: () =>
            createTsEngine({
              openOutput: async () => {
                const store = createMemoryOutput();
                return {
                  ...store,
                  get total() {
                    return store.total;
                  },
                  get full() {
                    return store.full;
                  },
                  append: (lines) => {
                    appends += 1;
                    return appends > 3 ? Promise.reject(taken()) : store.append(lines);
                  },
                };
              },
            }),
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('open_elsewhere'));
      const progress = values(parseProgress);
      const last = progress.at(-1);
      expect(last?.bytes).toBeGreaterThan(0);
      expect(last).toMatchObject({ bytes: progress.at(-2)?.bytes, lines: progress.at(-2)?.lines });
      // It stops there: the offer to read a copy is the page's (decision 30).
      const count = progress.length;
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(values(parseProgress).length).toBe(count);
      error.mockRestore();
    });

    it('opens a file that comes while the last one waits for its held output, and says nothing of the last', async () => {
      // The first open of an output file tries again for about 5 s while it's
      // held (isoloop/web#462); the next file opens after that wait ends.
      const dir = fakeDirectory();
      let tries = 0;
      dir.refuse = () => {
        tries += 1;
        return taken();
      };
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(
        startEngine(bus, {
          createEngine: () =>
            createTsEngine({
              openOutput: (id) =>
                id === 'held'
                  ? createOpfsOutput(dir, 'held.ndjson')
                  : Promise.resolve(createMemoryOutput()),
            }),
        }).stop,
      );
      const text = '{"a":1}\n{"a":2}\n';
      const file = (id: string) => ({
        id,
        name: `${id}.ndjson`,
        size: text.length,
        file: new Blob([text]),
      });
      await bus.publish(fileOpened, file('held'));
      await vi.waitFor(() => expect(tries).toBeGreaterThan(0));
      await bus.publish(fileOpened, file('next'));
      vi.useFakeTimers();
      try {
        // Nothing of the next file goes out while the held file still waits:
        // the next file's first record comes only after the held file's last try.
        let triesAtFirstNext: number | undefined;
        await vi.waitFor(
          async () => {
            await vi.advanceTimersByTimeAsync(HELD_RETRY_MS / 5);
            if (
              triesAtFirstNext === undefined &&
              values(parseProgress).some((p) => p.id === 'next')
            )
              triesAtFirstNext = tries;
            expect(values(parseProgress).at(-1)).toMatchObject({ id: 'next', lines: 2 });
          },
          { timeout: 5_000 },
        );
        expect(triesAtFirstNext).toBe(HELD_TRIES);
        // The held file's refusal, once its wait ends, is moot: no code goes out for it.
        await vi.advanceTimersByTimeAsync(HELD_TRIES * HELD_RETRY_MS);
      } finally {
        vi.useRealTimers();
        error.mockRestore();
      }
      expect(tries).toBe(HELD_TRIES);
      expect(values(parseProgress).filter((p) => p.blocked !== undefined)).toEqual([]);
      expect(values(parseProgress).at(-1)).toMatchObject({ id: 'next', lines: 2 });
    });

    it('drops the code when a file opens again', async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      let refuse = true;
      stops.push(
        startEngine(bus, {
          createEngine: () =>
            createTsEngine({
              openOutput: async () => {
                if (refuse) throw taken();
                return createMemoryOutput();
              },
            }),
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('open_elsewhere'));
      refuse = false;
      await bus.publish(fileOpened, { ...opened, id: 'f2' });
      await parsed(() => values(parseCheckpoint));
      expect(values(parseProgress).at(-1)).not.toHaveProperty('blocked');
      expect(values(parseProgress).at(-1)?.id).toBe('f2');
      error.mockRestore();
    });
  });

  describe('when a parse stops on any other error (decision 78)', () => {
    it.each([
      ['no_space', 'a full quota', () => new DOMException('full', 'QuotaExceededError')],
      ['failed', 'a quota-like error by another name', () => new DOMException('x', 'QuotaError')],
      ['failed', 'any other error', () => new Error('disk on fire')],
    ])('publishes %s for %s, with the progress it had', async (code, _what, fail) => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(startEngine(bus, { publishEveryMs: 0, createEngine: failingAppends(fail) }).stop);
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe(code));
      const progress = values(parseProgress);
      expect(progress.at(-1)?.bytes).toBeGreaterThan(0);
      expect(progress.at(-1)).toMatchObject({
        bytes: progress.at(-2)?.bytes,
        lines: progress.at(-2)?.lines,
      });
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });

    it("publishes failed when the file itself can't be read", async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(startEngine(bus, { readFile: () => Promise.reject(new Error('gone')) }).stop);
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('failed'));
      error.mockRestore();
    });

    it("doesn't open the file again for a checkpoint that arrives after an open that failed", async () => {
      const { checkpoint } = await stoppedPast(0.5);
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      let reads = 0;
      stops.push(
        startEngine(bus, {
          readFile: () => {
            reads += 1;
            return Promise.reject(new Error('gone'));
          },
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('failed'));
      expect(reads).toBe(1);
      // Ahead of anything the engine has: without the stop it would open the file again.
      await bus.publish(parseCheckpoint, checkpoint, { key: CURRENT });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(reads).toBe(1);
      expect(values(parseProgress).filter((p) => p.blocked)).toHaveLength(1);
      error.mockRestore();
    });

    it('stops there, a new plan included, and still pages the input', async () => {
      const { bus, values, request } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(
        startEngine(bus, {
          publishEveryMs: 0,
          createEngine: failingAppends(() => new DOMException('full', 'QuotaExceededError')),
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      const count = values(parseProgress).length;
      const before = await request({ of: 'output', from: 0, count: 5 });
      expect(before.total).toBeGreaterThan(0);
      await bus.publish(query, { ...PLANS['count-by-service'], planId: 'q790' }, { key: CURRENT });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(values(parseProgress).length).toBe(count);
      expect(values(parseProgress).at(-1)?.blocked).toBe('no_space');
      const page = await request({ of: 'input', from: 0, count: 2 });
      expect(page.lines.length).toBe(2);
      expect(page.total).toBeGreaterThan(0);
      // The new plan waits for the next open: the output is still the one made before the stop.
      expect(await request({ of: 'output', from: 0, count: 5 })).toEqual(before);
      error.mockRestore();
    });

    it('applies a plan that came during the stop when the next file opens', async () => {
      const { bus, values, request } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(
        startEngine(bus, {
          publishEveryMs: 0,
          createEngine: failingAppends(() => new DOMException('full', 'QuotaExceededError')),
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      await bus.publish(query, { ...PLANS['count-by-service'], planId: 'q813' }, { key: CURRENT });
      // An aggregate's groups stay in the engine's memory, so this parse appends nothing.
      await bus.publish(fileOpened, { ...opened, id: 'f2' });
      await parsed(() => values(parseCheckpoint));
      expect(values(parseProgress).at(-1)).not.toHaveProperty('blocked');
      const out = await request({ of: 'output', from: 0, count: 10 });
      expect(out.lines.length).toBeGreaterThan(0);
      for (const line of out.lines) expect(line).toMatch(/^\{"service":.*"count":\d+\}$/);
      error.mockRestore();
    });

    it.each([
      ['every slice', 0],
      ['a state still to send at the stop', 60_000],
    ])(
      'holds a plan delivered while the slice that fails is still running, with %s',
      async (_what, publishEveryMs) => {
        const { bus, values, request } = memoryBus();
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const failing = { on: true, gate: { inFlight: gate(), release: gate() } };
        const { inFlight, release } = failing.gate;
        stops.push(
          startEngine(bus, { publishEveryMs, createEngine: quotaEngine(failing).create }).stop,
        );
        await bus.publish(fileOpened, opened);
        await inFlight.opened;
        // Queued behind the slice that fails, so it answers with the output made before the stop.
        const before = request({ of: 'output', from: 0, count: 5 });
        await bus.publish(query, { ...PLANS['count'], planId: 'q839' }, { key: CURRENT });
        release.open();
        await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
        await new Promise((resolve) => setTimeout(resolve, 100));
        const kept = await before;
        expect(kept.total).toBeGreaterThan(0);
        expect(kept.lines[0]).not.toMatch(COUNT_LINE);
        expect(await request({ of: 'output', from: 0, count: 5 })).toEqual(kept);
        // The plan was held, not dropped: the next open applies it.
        failing.on = false;
        await bus.publish(fileOpened, { ...opened, id: 'f2' });
        await parsed(() => values(parseCheckpoint));
        expect((await request({ of: 'output', from: 0, count: 5 })).lines).toEqual([
          expect.stringMatching(COUNT_LINE),
        ]);
        error.mockRestore();
      },
    );

    it('applies, at the next open, a plan delivered while the open that fails is still reading the file', async () => {
      const { bus, values, request } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const reading = gate();
      const release = gate();
      let fail = true;
      stops.push(
        startEngine(bus, {
          publishEveryMs: 0,
          readFile: async (file) => {
            if (!fail) return delayed(0)(file);
            reading.open();
            await release.opened;
            throw new Error('gone');
          },
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await reading.opened;
      await bus.publish(query, { ...PLANS['count'], planId: 'q877' }, { key: CURRENT });
      release.open();
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('failed'));
      fail = false;
      await bus.publish(fileOpened, { ...opened, id: 'f2' });
      await parsed(() => values(parseCheckpoint));
      expect((await request({ of: 'output', from: 0, count: 5 })).lines).toEqual([
        expect.stringMatching(COUNT_LINE),
      ]);
      error.mockRestore();
    });

    it('applies the newer of two plans when the older was held and the newer is queued at the open', async () => {
      const { bus, values, request } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failing = { on: true };
      stops.push(
        startEngine(bus, { publishEveryMs: 0, createEngine: quotaEngine(failing).create }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      await bus.publish(query, { ...PLANS['count-by-service'], planId: 'q898' }, { key: CURRENT });
      failing.on = false;
      // The newer plan's turn in the queue comes after the open below has begun.
      void bus.publish(query, { ...PLANS['count'], planId: 'q901' }, { key: CURRENT });
      await bus.publish(fileOpened, { ...opened, id: 'f2' });
      await parsed(() => values(parseCheckpoint));
      expect((await request({ of: 'output', from: 0, count: 5 })).lines).toEqual([
        expect.stringMatching(COUNT_LINE),
      ]);
      error.mockRestore();
    });

    it("keeps the plan's id and output counts on the blocked record, and gives a held plan its id only once applied", async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failing = { on: true };
      stops.push(
        startEngine(bus, { publishEveryMs: 0, createEngine: quotaEngine(failing).create }).stop,
      );
      await bus.publish(query, { ...PLANS['all'], planId: 'p0' }, { key: CURRENT });
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      const progress = values(parseProgress);
      const stop = progress.at(-1);
      // The last good state, then the same with the code.
      expect(stop).toEqual({ ...progress.at(-2), blocked: 'no_space' });
      expect(stop).toMatchObject({ id: opened.id, planId: 'p0' });
      expect(stop?.outputLines).toBeGreaterThan(0);
      expect(stop?.outputBytes).toBeGreaterThan(0);

      // A plan during the stop is held: nothing says it's applied.
      const before = values(parseProgress).length;
      await bus.publish(query, { ...PLANS['count'], planId: 'p1' }, { key: CURRENT });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(
        values(parseProgress)
          .slice(before)
          .some((p) => p.planId === 'p1'),
      ).toBe(false);
      // The next open applies it, and its records carry its id.
      failing.on = false;
      await bus.publish(fileOpened, { ...opened, id: 'f2' });
      await parsed(() => values(parseCheckpoint));
      const f2 = values(parseProgress).filter((p) => p.id === 'f2');
      expect(f2.length).toBeGreaterThan(0);
      expect(f2.every((p) => p.planId === 'p1')).toBe(true);
      expect(f2.at(-1)?.outputLines).toBe(1);
      error.mockRestore();
    });

    it('never applies a plan it held over a newer one at a later open', async () => {
      const { bus, values, request } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failing = { on: true };
      stops.push(
        startEngine(bus, { publishEveryMs: 0, createEngine: quotaEngine(failing).create }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      await bus.publish(query, { ...PLANS['count-by-service'], planId: 'q919' }, { key: CURRENT });
      failing.on = false;
      await bus.publish(fileOpened, { ...opened, id: 'f2' });
      await parsed(() => values(parseCheckpoint));
      for (const line of (await request({ of: 'output', from: 0, count: 10 })).lines)
        expect(line).toMatch(SERVICE_LINE);
      await bus.publish(query, { ...PLANS['count'], planId: 'q925' }, { key: CURRENT });
      await vi.waitFor(async () =>
        expect((await request({ of: 'output', from: 0, count: 5 })).lines).toEqual([
          expect.stringMatching(COUNT_LINE),
        ]),
      );
      await bus.publish(fileOpened, { ...opened, id: 'f3' });
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.id).toBe('f3'));
      await parsed(() => values(parseCheckpoint));
      expect((await request({ of: 'output', from: 0, count: 5 })).lines).toEqual([
        expect.stringMatching(COUNT_LINE),
      ]);
      error.mockRestore();
    });

    // The old slice's error must not stop the new file: the slice is checked against the open it belongs to.
    it('parses a file opened while the slice that fails is still running, and says nothing of the old stop', async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failing = { on: true, gate: { inFlight: gate(), release: gate() } };
      const { inFlight, release } = failing.gate;
      stops.push(
        startEngine(bus, { publishEveryMs: 0, createEngine: quotaEngine(failing).create }).stop,
      );
      await bus.publish(fileOpened, opened);
      await inFlight.opened;
      failing.on = false;
      await bus.publish(fileOpened, { ...opened, id: 'f2' });
      release.open();
      await parsed(() => values(parseCheckpoint));
      expect(values(parseProgress).at(-1)?.id).toBe('f2');
      for (const progress of values(parseProgress)) expect(progress).not.toHaveProperty('blocked');
      error.mockRestore();
    });

    it('opens the file again for a checkpoint that arrives while the slice that fails is running, and stops with the code', async () => {
      const { checkpoint } = await stoppedPast(0.9);
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failing = { on: true, gate: { inFlight: gate(), release: gate() } };
      const { inFlight, release } = failing.gate;
      const { counted, create } = quotaEngine(failing);
      stops.push(startEngine(bus, { publishEveryMs: 0, createEngine: create }).stop);
      await bus.publish(fileOpened, opened);
      await inFlight.opened;
      // Ahead of the parse: the open it makes is newer than the slice, whose error is moot.
      await bus.publish(parseCheckpoint, checkpoint, { key: CURRENT });
      release.open();
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      expect(values(parseProgress).filter((p) => p.blocked)).toHaveLength(1);
      expect(values(parseProgress).at(-1)?.reparsedBytes).toBeGreaterThan(0);
      const parses = counted.parses;
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(counted.parses).toBe(parses);
      error.mockRestore();
    });

    it('runs no slice after the stop, for a new plan or a checkpoint behind the parse', async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { counted, create } = quotaEngine({ on: true });
      stops.push(startEngine(bus, { publishEveryMs: 0, createEngine: create }).stop);
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      const parses = counted.parses;
      await bus.publish(query, { ...PLANS['count'], planId: 'q989' }, { key: CURRENT });
      await bus.publish(parseCheckpoint, lastOf(values(parseCheckpoint)), { key: CURRENT });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(counted.parses).toBe(parses);
      error.mockRestore();
    });

    it('sends the state of the last slice that went through before the code, not the last state sent', async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(
        startEngine(bus, {
          publishEveryMs: 60_000,
          createEngine: quotaEngine({ on: true }).create,
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      const progress = values(parseProgress).filter((p) => p.id === opened.id);
      // The first slice's state went out at once; the next two only with the stop.
      expect(progress).toHaveLength(3);
      const [first, state, last] = progress;
      expect(state?.bytes).toBeGreaterThan(first?.bytes ?? 0);
      expect(last).toEqual({ ...state, blocked: 'no_space' });
      expect(lastOf(values(parseCheckpoint)).offset).toBe(state?.bytes);
      error.mockRestore();
    });

    it("doesn't open the file again for a checkpoint that arrives after the stop", async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stops.push(
        startEngine(bus, {
          publishEveryMs: 0,
          createEngine: failingAppends(() => new DOMException('full', 'QuotaExceededError')),
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('no_space'));
      const last = lastOf(values(parseCheckpoint));
      const count = values(parseProgress).length;
      await bus.publish(
        parseCheckpoint,
        { ...last, offset: last.offset + 1, line: last.line + 1 },
        { key: CURRENT },
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(values(parseProgress).length).toBe(count);
      error.mockRestore();
    });

    it('drops the code when a file opens again', async () => {
      const { bus, values } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      let fail = true;
      stops.push(
        startEngine(bus, {
          publishEveryMs: 0,
          createEngine: () =>
            createTsEngine({
              openOutput: async () => {
                if (fail) throw new Error('broken');
                return createMemoryOutput();
              },
            }),
        }).stop,
      );
      await bus.publish(fileOpened, opened);
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('failed'));
      fail = false;
      await bus.publish(fileOpened, { ...opened, id: 'f2' });
      await parsed(() => values(parseCheckpoint));
      expect(values(parseProgress).at(-1)).not.toHaveProperty('blocked');
      error.mockRestore();
    });
  });

  it('waits for the checkpoint on the bus before it opens a file', async () => {
    const fake = memoryBus({}, 150);
    stops.push(startEngine(fake.bus).stop);
    await fake.bus.publish(fileOpened, opened);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.values(parseCheckpoint)).toEqual([]);
    await parsed(() => fake.values(parseCheckpoint));
  });

  it('waits for the view from when a file arrives, however long the bus takes to answer', async () => {
    const before = await stoppedPast(1 / 2);
    // Nothing for longer than `watchWaitMs`; then the file, the view, and the
    // subscription's checkpoint, each later.
    const fake = memoryBus({ [fileOpened.name]: 200, [parseCheckpoint.name]: 400 }, 250);
    await fake.bus.publish(fileOpened, opened);
    await fake.bus.publish(parseCheckpoint, before.checkpoint, { key: CURRENT });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stops.push(startEngine(fake.bus, { watchWaitMs: 100 }).stop);
    await parsed(() => fake.values(parseCheckpoint));
    expectRising(fake.values(parseCheckpoint));
    expect([...before.errors, ...contractErrors(fake.values(parseErrors))]).toEqual(wantErrors);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  describe('with a first view that comes after the wait', () => {
    it('opens again from it, with one open, when the file was still being read', async () => {
      const before = await stoppedPast(1 / 2);
      // The view comes once the open the wait started is reading the file.
      const view = gate();
      const fake = memoryBus({ [parseCheckpoint.name]: 10_000 }, view.opened);
      await fake.bus.publish(fileOpened, opened);
      await fake.bus.publish(parseCheckpoint, before.checkpoint, { key: CURRENT });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { counted, create } = countingOpens();
      const readFile = async (file: { file: Blob } | { path: string }): Promise<Blob> => {
        view.open();
        return delayed(30)(file);
      };
      stops.push(startEngine(fake.bus, { watchWaitMs: 20, readFile, createEngine: create }).stop);
      await parsed(() => fake.values(parseCheckpoint));
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
      expectRising(fake.values(parseCheckpoint));
      // The open the wait started was still reading the file: only the view's runs.
      expect(counted.opens).toBe(1);
      expect(lastOf(fake.values(parseProgress)).reparsedBytes).toBeGreaterThan(0);
      expect(lastOf(fake.values(parseStats))).toEqual(want.stats);
    });

    it('opens again from it, and never moved the checkpoint back, when the parse had begun', async () => {
      const before = await stoppedPast(1 / 2);
      // The view comes after the first slice, a short one, well below the
      // saved checkpoint.
      const view = gate();
      const fake = memoryBus({ [parseCheckpoint.name]: 10_000 }, view.opened);
      await fake.bus.publish(fileOpened, opened);
      await fake.bus.publish(parseCheckpoint, before.checkpoint, { key: CURRENT });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      let opens = 0;
      let slices = 0;
      const create = (): Engine => {
        const engine = createTsEngine();
        return {
          ...engine,
          open: (input, from) => {
            opens += 1;
            return engine.open(input, from);
          },
          parse: async (slice) => {
            slices += 1;
            if (slices > 1) return engine.parse(slice);
            const step = await engine.parse({ sliceMs: 1 });
            expect(step.checkpoint.offset).toBeLessThan(before.checkpoint.offset);
            view.open();
            return step;
          },
        };
      };
      stops.push(startEngine(fake.bus, { watchWaitMs: 20, createEngine: create }).stop);
      await parsed(() => fake.values(parseCheckpoint));
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
      expectRising(fake.values(parseCheckpoint));
      expect(opens).toBe(2);
      expect(lastOf(fake.values(parseProgress)).reparsedBytes).toBeGreaterThan(0);
      expect(lastOf(fake.values(parseStats))).toEqual(want.stats);
    });
  });

  describe('with the subscription’s checkpoint before the first view', () => {
    it('opens the file once, when the view comes', async () => {
      const before = await stoppedPast(1 / 2);
      const fake = memoryBus({ [parseCheckpoint.name]: 10 }, 30);
      await fake.bus.publish(fileOpened, opened);
      await fake.bus.publish(parseCheckpoint, before.checkpoint, { key: CURRENT });
      const { counted, create } = countingOpens();
      stops.push(startEngine(fake.bus, { createEngine: create }).stop);
      await parsed(() => fake.values(parseCheckpoint));
      expect(counted.opens).toBe(1);
      expectRising(fake.values(parseCheckpoint));
    });

    it('opens the file once, from it, when the view never comes, and leaves it done', async () => {
      const before = await stoppedPast(0.3);
      const fake = memoryBus({ [parseCheckpoint.name]: 20 }, 'never');
      await fake.bus.publish(fileOpened, opened);
      await fake.bus.publish(parseCheckpoint, before.checkpoint, { key: CURRENT });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { counted, create } = countingOpens();
      stops.push(startEngine(fake.bus, { watchWaitMs: 1_200, createEngine: create }).stop);
      await parsed(() => fake.values(parseCheckpoint));
      // Time for a second open, were one to come after the parse.
      await new Promise((resolve) => setTimeout(resolve, 1_300));
      expect(counted.opens).toBe(1);
      // One warning, for the view that never came; none after the parse.
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
      expect(lastOf(fake.values(parseProgress)).reparsedBytes).toBe(before.checkpoint.offset);
      expectRising(fake.values(parseCheckpoint));
    });
  });

  it('clears the wait for the view when stopped', async () => {
    const fake = memoryBus({}, 'never');
    const started = vi.spyOn(globalThis, 'setTimeout');
    const cleared = vi.spyOn(globalThis, 'clearTimeout');
    /** The timers set for the wait, by its 60 s delay. */
    const waits = (): unknown[] => {
      const found: unknown[] = [];
      for (const [n, call] of started.mock.calls.entries()) {
        const result: unknown = started.mock.results[n]?.value;
        if (call[1] === 60_000) found.push(result);
      }
      return found;
    };
    const { stop } = startEngine(fake.bus, { watchWaitMs: 60_000 });
    // The wait starts with the first file, not before.
    expect(waits()).toEqual([]);
    await fake.bus.publish(fileOpened, opened);
    expect(waits()).toHaveLength(1);
    stop();
    expect(cleared).toHaveBeenCalledWith(waits()[0]);
    started.mockRestore();
    cleared.mockRestore();
  });

  it('opens the file without the checkpoint on the bus when its watch never answers', async () => {
    const fake = memoryBus({}, 'never');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stops.push(startEngine(fake.bus, { watchWaitMs: 50 }).stop);
    await fake.bus.publish(fileOpened, opened);
    await parsed(() => fake.values(parseCheckpoint));
    // With no view, the only checkpoint it publishes is the file's end.
    expect(fake.values(parseCheckpoint).map((c) => c.offset)).toEqual([want.bytes]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('logs nothing for a file that fails to read after the engine stopped', async () => {
    const fake = memoryBus();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = gate();
    let reading = false;
    const { stop } = startEngine(fake.bus, {
      readFile: async () => {
        reading = true;
        await failing.opened;
        throw new Error('gone');
      },
    });
    await fake.bus.publish(fileOpened, opened);
    await vi.waitFor(() => expect(reading).toBe(true));
    stop();
    failing.open();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('drops a checkpoint from another file', async () => {
    const { bus, values } = memoryBus();
    const other: Checkpoint = {
      id: 'another',
      offset: 10,
      line: 1,
      stats: { ...want.stats, records: 999_999 },
    };
    await bus.publish(parseCheckpoint, other, { key: CURRENT });
    stops.push(startEngine(bus).stop);
    await bus.publish(fileOpened, opened);
    await parsed(() => values(parseCheckpoint));
    expect(lastOf(values(parseStats))).toEqual(want.stats);
  });

  describe('after the bus lost its topics (isoloop/web#517)', () => {
    const plan = PLANS['errors'] ?? expect.fail('no such plan');
    /** What the shell publishes again: the plan, then the file. */
    const again = async (bus: EditorBus, planId: string, file = opened): Promise<void> => {
      await bus.publish(query, { ...plan, planId }, { key: CURRENT });
      await bus.publish(fileOpened, file);
    };

    it('says it’s up again when no file is open, and sends nothing else', () => {
      const { bus, logs, values, crash } = memoryBus();
      stops.push(startEngine(bus).stop);
      crash();
      expect(values(parseProgress)).toEqual([EMPTY_PROGRESS]);
      expect([...logs.keys()]).toEqual([parseProgress.name]);
    });

    it('publishes its last state once more after a finished parse, and doesn’t parse again', async () => {
      const { bus, values, crash } = memoryBus();
      const { counted, create } = countingOpens();
      stops.push(startEngine(bus, { createEngine: create }).stop);
      await again(bus, 'p1');
      await parsed(() => values(parseCheckpoint));
      const last = {
        progress: lastOf(values(parseProgress)),
        stats: lastOf(values(parseStats)),
        checkpoint: lastOf(values(parseCheckpoint)),
      };
      crash();
      await again(bus, 'p1');
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(values(parseProgress)).toEqual([last.progress]);
      expect(last.progress).toMatchObject({ id: 'f1', planId: 'p1', bytes: want.bytes });
      expect(values(parseStats)).toEqual([last.stats]);
      expect(values(parseCheckpoint)).toEqual([last.checkpoint]);
      // Each of the file's first errors once: none is counted twice.
      expect(contractErrors(values(parseErrors))).toEqual(wantErrors);
      expect(counted.opens).toBe(1);
    });

    it('goes on with a running parse, from where it was', async () => {
      const { bus, values, crash, onPublish } = memoryBus();
      const { counted, create } = countingOpens();
      stops.push(startEngine(bus, { publishEveryMs: 0, createEngine: create }).stop);
      const half = new Promise<number>((resolve) => {
        let done = false;
        onPublish((name, value) => {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the topic's value
          const { bytes: at } = value as { bytes: number };
          if (done || name !== parseProgress.name || at < want.bytes / 2) return;
          done = true;
          resolve(at);
        });
      });
      await again(bus, 'p1');
      const at = await half;
      crash();
      await again(bus, 'p1');
      await parsed(() => values(parseCheckpoint));
      const seen = values(parseProgress).map((p) => p.bytes);
      expect(seen[0]).toBeGreaterThanOrEqual(at);
      expect(seen).toEqual(seen.toSorted((a, b) => a - b));
      expectRising(values(parseCheckpoint));
      expect(lastOf(values(parseProgress)).reparsedBytes).toBe(0);
      expect(lastOf(values(parseStats))).toEqual(want.stats);
      expect(counted.opens).toBe(1);
    });

    it('lets an engine that restarts later resume with the file, the plan and the checkpoint', async () => {
      const first = memoryBus();
      const { stop } = startEngine(first.bus, { publishEveryMs: 0 });
      const crashed = crashPast(first.onPublish, stop, 0.5);
      await again(first.bus, 'p1');
      const checkpoint = await crashed;
      first.crash();
      // The engine was stopped, so only the shell publishes: it parses from the start.
      expect(first.logs.size).toBe(0);
      await again(first.bus, 'p1');
      const second = startEngine(first.bus, { publishEveryMs: 0 });
      await vi.waitFor(
        () =>
          expect(first.values(parseCheckpoint).at(-1)?.offset).toBeGreaterThan(checkpoint.offset),
        PARSE,
      );
      // The engine is up this time, so the checkpoint goes out again too.
      first.crash();
      const kept = lastOf(first.values(parseCheckpoint));
      await again(first.bus, 'p1');
      second.stop();
      const before = first.values(parseProgress).length;
      stops.push(startEngine(first.bus).stop);
      // Its own records: the second engine may have reached the file's end.
      await vi.waitFor(
        () =>
          expect(first.values(parseProgress).slice(before).at(-1)?.outputBytes).toBe(want.bytes),
        PARSE,
      );
      expect(lastOf(first.values(parseProgress))).toMatchObject({ id: 'f1', planId: 'p1' });
      expect(lastOf(first.values(parseProgress)).reparsedBytes).toBeGreaterThanOrEqual(kept.offset);
      expect(lastOf(first.values(parseStats))).toEqual(want.stats);
    });

    it('never goes back to a file or a plan it replaced', async () => {
      const { bus, values, crash } = memoryBus();
      stops.push(startEngine(bus).stop);
      await again(bus, 'p1');
      await again(bus, 'p2', { ...opened, id: 'f2' });
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.planId).toBe('p2'), PARSE);
      crash();
      // An older pair, then the newer one again, as re-sent publishes can come.
      await again(bus, 'p1');
      await again(bus, 'p2', { ...opened, id: 'f2' });
      await parsed(() => values(parseCheckpoint));
      const seen = values(parseProgress);
      expect(new Set(seen.map((p) => p.id))).toEqual(new Set(['f2']));
      expect(new Set(seen.map((p) => p.planId))).toEqual(new Set(['p2']));
      const outputs = seen.map((p) => p.outputBytes);
      expect(outputs).toEqual(outputs.toSorted((a, b) => a - b));
    });

    it('takes a newer file and plan that come after the ones sent again', async () => {
      const { bus, values, crash } = memoryBus();
      stops.push(startEngine(bus).stop);
      await again(bus, 'p1');
      await parsed(() => values(parseCheckpoint));
      crash();
      await again(bus, 'p1');
      await again(bus, 'p2', { ...opened, id: 'f2' });
      await vi.waitFor(
        () =>
          expect(lastOf(values(parseProgress))).toMatchObject({
            id: 'f2',
            planId: 'p2',
            outputBytes: want.bytes,
          }),
        PARSE,
      );
    });

    it('sends a stop’s code again, and the parse stays stopped', async () => {
      const { bus, values, crash } = memoryBus();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { counted, create } = countingOpens();
      let reads = 0;
      stops.push(
        startEngine(bus, {
          createEngine: create,
          readFile: () => {
            reads += 1;
            return Promise.reject(new Error('gone'));
          },
        }).stop,
      );
      await again(bus, 'p1');
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('failed'), PARSE);
      const stop = lastOf(values(parseProgress));
      crash();
      await again(bus, 'p1');
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(values(parseProgress)).toEqual([stop]);
      expect(reads).toBe(1);
      expect(counted.opens).toBe(0);
      error.mockRestore();
    });

    it('sends no checkpoint again that it held back', async () => {
      // The watch never answers, so the engine publishes none before the file's end.
      const { bus, values, crash, onPublish } = memoryBus({}, 'never');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const slice = new Promise<void>((resolve) => {
        onPublish((name, value) => {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the topic's value
          if (name === parseProgress.name && (value as { bytes: number }).bytes > 0) resolve();
        });
      });
      stops.push(startEngine(bus, { publishEveryMs: 0, watchWaitMs: 0 }).stop);
      await bus.publish(fileOpened, opened);
      await slice;
      crash();
      expect(values(parseProgress)).toHaveLength(1);
      expect(values(parseCheckpoint)).toEqual([]);
      warn.mockRestore();
    });

    it('sends only the open file’s errors again, and nothing once stopped', async () => {
      const { bus, values, crash } = memoryBus();
      const { stop } = startEngine(bus);
      await bus.publish(fileOpened, opened);
      await parsed(() => values(parseCheckpoint));
      const clean = new Blob(['{"n":1}\n']);
      await bus.publish(fileOpened, { id: 'f2', name: 'clean', size: clean.size, file: clean });
      await vi.waitFor(() => expect(values(parseProgress).at(-1)?.id).toBe('f2'), PARSE);
      crash();
      expect(values(parseErrors)).toEqual([]);
      expect(values(parseProgress).map((p) => p.id)).toEqual(['f2']);
      stop();
      crash();
      expect(values(parseProgress)).toEqual([]);
    });
  });

  it('stops publishing once stopped', async () => {
    const { bus, values } = memoryBus();
    const { stop } = startEngine(bus, { publishEveryMs: 0 });
    await bus.publish(fileOpened, opened);
    await vi.waitFor(() => expect(values(parseCheckpoint).length).toBeGreaterThan(0));
    stop();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const count = values(parseCheckpoint).length;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(values(parseCheckpoint).length).toBe(count);
  });
});

/**
 * A directory of in-memory files reached through sync access handles, as
 * `file.keep` copies into. `failWrite` makes a write throw that error.
 */
function keepDirectory({
  failHandle,
  failWrite,
  onWrite,
  held = 0,
  room = Infinity,
}: {
  /** Bytes a file may hold: past them a write writes what fits and returns the shorter count, as Firefox does. */
  room?: number;
  /** Each write throws this. */
  failWrite?: DOMException;
  /** Hears each write, with how many there have been. */
  onWrite?: (writes: number) => void;
  /** How many tries at a sync access handle fail as held by another first. */
  held?: number;
  /** Each try at a sync access handle throws this. */
  failHandle?: DOMException;
} = {}) {
  const files = new Map<string, Uint8Array>();
  const calls = { handles: 0, held: 0, writes: 0, removed: [] as string[] };
  let open = 0;
  const grow = (name: string, size: number): Uint8Array => {
    const now = files.get(name) ?? new Uint8Array(0);
    if (now.length >= size) return now;
    const next = new Uint8Array(size);
    next.set(now);
    files.set(name, next);
    return next;
  };
  const dir: KeepDirectory = {
    async rename(from, to) {
      const moved = files.get(from);
      if (!moved) throw new DOMException(from, 'NotFoundError');
      files.set(to, moved);
      files.delete(from);
    },
    async getFileHandle(name, options) {
      // As Chromium refuses a backslash in a name.
      if (name.includes('\\')) throw new TypeError(`Name is not allowed: ${name}`);
      if (!files.has(name)) {
        if (!options.create) throw new DOMException(name, 'NotFoundError');
        files.set(name, new Uint8Array(0));
      }
      return {
        async createSyncAccessHandle(): Promise<SyncHandle> {
          if (failHandle) throw failHandle;
          if (calls.held < held) {
            calls.held += 1;
            throw new DOMException('held', 'NoModificationAllowedError');
          }
          calls.handles += 1;
          open += 1;
          return {
            read: () => 0,
            write(buffer, { at }) {
              if (failWrite) throw failWrite;
              calls.writes += 1;
              const fits = buffer.subarray(0, Math.max(0, Math.min(buffer.length, room - at)));
              grow(name, at + fits.length).set(fits, at);
              onWrite?.(calls.writes);
              return fits.length;
            },
            truncate: (size) =>
              void files.set(name, (files.get(name) ?? new Uint8Array(0)).slice(0, size)),
            flush: () => {},
            close: () => {
              open -= 1;
            },
          };
        },
      };
    },
    async removeEntry(name) {
      calls.removed.push(name);
      files.delete(name);
    },
  };
  return {
    dir,
    files,
    calls,
    get open() {
      return open;
    },
  };
}

type Kept = { path: string } | { refused: string };

const NOTHING = (): void => {};

describe('file.keep (decision 84)', () => {
  /** A file of a few MiB, so the copy takes several pieces. */
  const big = new Uint8Array(3 * 1024 * 1024 + 17).map((_, i) => i % 251);
  const bigOpened = { id: 'k1', name: 'logs.ndjson', size: big.length, file: new Blob([big]) };

  /** Starts the engine with `bigOpened` open and a keep directory. */
  async function withFile(dir: KeepDirectory | undefined, estimate = async () => ({})) {
    const fake = memoryBus();
    const { stop } = startEngine(fake.bus, {
      createEngine: () => createTsEngine({ openOutput: async () => createMemoryOutput() }),
      keepDirectory: async () => dir,
      estimate,
    });
    stops.push(stop);
    await fake.bus.publish(fileOpened, bigOpened);
    await vi.waitFor(async () =>
      expect((await fake.request({ of: 'input', from: 0, count: 1 })).total).toBeGreaterThan(0),
    );
    return Object.assign(fake, { stop });
  }

  it('gives timers a turn between pieces', async () => {
    const kept = keepDirectory();
    const fake = await withFile(kept.dir);
    let writesWhenTimerRan = -1;
    const copying = fake.ask<Kept>(fileKeep, { id: 'k1' });
    setTimeout(() => {
      writesWhenTimerRan = kept.calls.writes;
    }, 0);
    await copying;
    expect(kept.calls.writes).toBe(4);
    expect(writesWhenTimerRan).toBeGreaterThanOrEqual(0);
    expect(writesWhenTimerRan).toBeLessThan(4);
  });

  it('stops copying when the engine stops, renaming nothing and removing the part', async () => {
    let stop = NOTHING;
    const kept = keepDirectory({ onWrite: (writes) => writes === 1 && stop() });
    const fake = await withFile(kept.dir);
    ({ stop } = fake);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'failed' });
    errors.mockRestore();
    expect(kept.calls.removed).toEqual(['part-k1-logs.ndjson']);
    expect(kept.calls.writes).toBe(1);
    expect(kept.files.size).toBe(0);
    expect(kept.open).toBe(0);
  });

  it('answers failed at once for a name the browser refuses, and tries again when asked again', async () => {
    const kept = keepDirectory();
    const fake = memoryBus();
    stops.push(
      startEngine(fake.bus, {
        createEngine: () => createTsEngine({ openOutput: async () => createMemoryOutput() }),
        keepDirectory: async () => kept.dir,
      }).stop,
    );
    await fake.bus.publish(fileOpened, { ...bigOpened, name: 'a\\b.ndjson' });
    await vi.waitFor(async () =>
      expect((await fake.request({ of: 'input', from: 0, count: 1 })).total).toBeGreaterThan(0),
    );
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'failed' });
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'failed' });
    expect(errors).toHaveBeenCalledTimes(2);
    errors.mockRestore();
    expect(kept.files.size).toBe(0);
  });

  it('removes the part when no handle can be had on it, and answers failed', async () => {
    const kept = keepDirectory({ failHandle: new DOMException('no', 'NotReadableError') });
    const fake = await withFile(kept.dir);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'failed' });
    errors.mockRestore();
    expect(kept.calls.removed).toEqual(['part-k1-logs.ndjson']);
    expect(kept.files.size).toBe(0);
  });

  it('copies again when the kept file is gone, as after "clear stored files"', async () => {
    const kept = keepDirectory();
    const fake = await withFile(kept.dir);
    const path = { path: 'editor/files/kept-k1-logs.ndjson' };
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual(path);
    kept.files.delete('kept-k1-logs.ndjson');
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual(path);
    expect(kept.files.get('kept-k1-logs.ndjson')).toEqual(big);
    expect(kept.calls.handles).toBe(2);
  });

  it('waits for a handle another still holds, as after the engine restarted mid-copy', async () => {
    const kept = keepDirectory({ held: 2 });
    const fake = await withFile(kept.dir);
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({
      path: 'editor/files/kept-k1-logs.ndjson',
    });
    expect(kept.calls.held).toBe(2);
  });

  it('copies the open file in pieces and answers with its path, answering pages meanwhile', async () => {
    const kept = keepDirectory();
    const fake = await withFile(kept.dir);
    const copying = fake.ask<Kept>(fileKeep, { id: 'k1' });
    // A page asked during the copy is answered before the copy ends.
    let copied = false;
    void copying.then(() => {
      copied = true;
    });
    await fake.request({ of: 'input', from: 0, count: 1 });
    expect(copied).toBe(false);
    // Mid-copy, the file is only under its part name: nothing shows as kept.
    expect([...kept.files.keys()]).toEqual(['part-k1-logs.ndjson']);
    expect(await copying).toEqual({ path: 'editor/files/kept-k1-logs.ndjson' });
    expect(kept.files.get('kept-k1-logs.ndjson')).toEqual(big);
    expect([...kept.files.keys()]).toEqual(['kept-k1-logs.ndjson']);
    expect(kept.calls.writes).toBe(4);
    // The handle is open for the copy only.
    expect(kept.open).toBe(0);
  });

  it('makes one copy for the same request twice, and gives the same path after it', async () => {
    const kept = keepDirectory();
    const fake = await withFile(kept.dir);
    const [a, b] = await Promise.all([
      fake.ask<Kept>(fileKeep, { id: 'k1' }),
      fake.ask<Kept>(fileKeep, { id: 'k1' }),
    ]);
    expect(a).toEqual({ path: 'editor/files/kept-k1-logs.ndjson' });
    expect(b).toEqual(a);
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual(a);
    expect(kept.calls.handles).toBe(1);
  });

  it('refuses a file that isn’t the one open with not_open', async () => {
    const fake = memoryBus();
    stops.push(startEngine(fake.bus, { keepDirectory: async () => keepDirectory().dir }).stop);
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'not_open' });
    const open = await withFile(keepDirectory().dir);
    expect(await open.ask<Kept>(fileKeep, { id: 'other' })).toEqual({ refused: 'not_open' });
  });

  it('refuses a file kept before once another is open, and holds only the open one’s keep', async () => {
    const kept = keepDirectory();
    const fake = await withFile(kept.dir);
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({
      path: 'editor/files/kept-k1-logs.ndjson',
    });
    await fake.bus.publish(fileOpened, { ...bigOpened, id: 'k2' });
    await vi.waitFor(async () =>
      expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'not_open' }),
    );
    expect(await fake.ask<Kept>(fileKeep, { id: 'k2' })).toEqual({
      path: 'editor/files/kept-k2-logs.ndjson',
    });
    expect(kept.calls.handles).toBe(2);
  });

  it('refuses with no_opfs where there is no sync access handle', async () => {
    const fake = await withFile(undefined);
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'no_opfs' });
  });

  it('refuses with no_space when the estimate leaves too little, without writing', async () => {
    const kept = keepDirectory();
    const fake = await withFile(kept.dir, async () => ({ quota: 1_000, usage: 10 }));
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'no_space' });
    expect(kept.calls.handles).toBe(0);
  });

  it('refuses with no_space on a quota error mid-copy, removes what it wrote, and tries again when asked again', async () => {
    const kept = keepDirectory({ failWrite: new DOMException('full', 'QuotaExceededError') });
    const fake = await withFile(kept.dir);
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'no_space' });
    expect(kept.calls.removed).toEqual(['part-k1-logs.ndjson']);
    expect(kept.files.size).toBe(0);
    expect(kept.open).toBe(0);
    // A refusal isn't kept: asking again copies again.
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'no_space' });
    expect(kept.calls.handles).toBe(2);
  });

  it('refuses with no_space when a write comes back short, as Firefox does at the quota, keeping nothing', async () => {
    const kept = keepDirectory({ room: 10 });
    const fake = await withFile(kept.dir);
    expect(await fake.ask<Kept>(fileKeep, { id: 'k1' })).toEqual({ refused: 'no_space' });
    expect(kept.calls.removed).toEqual(['part-k1-logs.ndjson']);
    expect(kept.files.size).toBe(0);
    expect(kept.open).toBe(0);
  });

  it('answers a file opened from its path with that path, copying nothing', async () => {
    const kept = keepDirectory();
    const fake = memoryBus();
    stops.push(
      startEngine(fake.bus, {
        keepDirectory: async () => kept.dir,
        readFile: async () => new Blob(['{"a":1}\n']),
        createEngine: () => createTsEngine({ openOutput: async () => createMemoryOutput() }),
      }).stop,
    );
    await fake.bus.publish(fileOpened, { id: 'p1', name: 'a', size: 8, path: 'editor/files/a' });
    expect(await fake.ask<Kept>(fileKeep, { id: 'p1' })).toEqual({ path: 'editor/files/a' });
    expect(kept.calls.handles).toBe(0);
  });
});

const small = {
  id: 'w1',
  name: 'small.ndjson',
  size: 24,
  file: new Blob(['{"a":1}\n{"a":2}\n{"a":3}\n']),
};

/** Opens `small` through the first of two writers and waits for the whole parse. */
async function parsedThrough(dir: FakeDirectory | undefined) {
  const ports = [fakeWriterPort(dir), fakeWriterPort(dir)] as const;
  let started = 0;
  const memory = memoryBus();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  stops.push(() => error.mockRestore());
  stops.push(
    startEngine(memory.bus, {
      writer: () => {
        const port = ports[started] ?? expect.fail('a third writer');
        started += 1;
        return port;
      },
    }).stop,
  );
  /** Opens it as `id`, and waits until it's parsed. */
  const open = async (id: string): Promise<void> => {
    await memory.bus.publish(fileOpened, { ...small, id });
    await vi.waitFor(() =>
      expect(memory.values(parseCheckpoint).at(-1)).toMatchObject({ id, offset: 24 }),
    );
  };
  await open('w1');
  const blocked = () => memory.values(parseProgress).filter((p) => p.blocked !== undefined);
  return { ...memory, ports, open, blocked };
}

describe('startEngine with a writer worker, as on the main thread (decision 80)', () => {
  it('writes its output through the worker and pages it back from there', async () => {
    const dir = fakeDirectory();
    const port = fakeWriterPort(dir);
    const { bus, values, request } = memoryBus();
    const { stop } = startEngine(bus, { writer: () => port });
    await bus.publish(fileOpened, small);
    await vi.waitFor(() => expect(values(parseCheckpoint).at(-1)?.offset).toBe(24));
    expect(new TextDecoder().decode(dir.files.get('w1.ndjson'))).toBe(
      '{"a":1}\n{"a":2}\n{"a":3}\n',
    );
    expect(await request({ of: 'output', from: 1, count: 2 })).toMatchObject({
      lines: ['{"a":2}', '{"a":3}'],
      total: 3,
    });
    // Stopping ends the worker, once the output is closed.
    stop();
    await vi.waitFor(() => expect(port.terminated).toBe(true));
    expect(dir.files.has('w1.ndjson')).toBe(false);
  });

  it.each([
    [
      'open_elsewhere',
      'another tab holds the output',
      (dir: FakeDirectory) => {
        dir.refuse = () => new DOMException('taken', 'NoModificationAllowedError');
      },
    ],
    [
      'open_elsewhere',
      'WebKit’s word for the same',
      (dir: FakeDirectory) => {
        dir.refuse = () => new DOMException('taken', 'InvalidStateError');
      },
    ],
    [
      'no_space',
      'the quota runs out',
      (dir: FakeDirectory) => {
        dir.room = 10;
      },
    ],
  ])('publishes %s when %s in the worker', async (code, _what, set) => {
    const dir = fakeDirectory();
    set(dir);
    const { bus, values } = memoryBus();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stops.push(startEngine(bus, { writer: () => fakeWriterPort(dir), publishEveryMs: 0 }).stop);
    await bus.publish(fileOpened, small);
    // A held file is tried again for about 5 s first: about HELD_TRIES checks,
    // each moving the fake clock a retry on, with room for a slow machine.
    vi.useFakeTimers();
    try {
      await vi.waitFor(
        async () => {
          await vi.advanceTimersByTimeAsync(HELD_RETRY_MS);
          expect(values(parseProgress).at(-1)?.blocked).toBe(code);
        },
        { timeout: 5_000 },
      );
    } finally {
      vi.useRealTimers();
      error.mockRestore();
    }
  });

  it('has no other call for the worker while an open waits for a held file (isoloop/web#479)', async () => {
    // The worker runs one call at a time, so a call sent during that wait of
    // about 5 s would sit it out. The engine closes a file's output before it
    // opens the next, and sends nothing while the open is on its way.
    const dir = fakeDirectory();
    const port = fakeWriterPort(dir);
    const post = vi.spyOn(port, 'postMessage');
    const sent = () => post.mock.calls.map(([call]) => call.call);
    const { bus, values, request } = memoryBus();
    stops.push(startEngine(bus, { writer: () => port }).stop);
    await bus.publish(fileOpened, small);
    await vi.waitFor(() => expect(values(parseCheckpoint).at(-1)?.offset).toBe(24));

    let tries = 0;
    dir.refuse = () => {
      tries += 1;
      return new DOMException('taken', 'NoModificationAllowedError');
    };
    await bus.publish(fileOpened, { ...small, id: 'held' });
    await vi.waitFor(() => expect(tries).toBeGreaterThan(0));
    expect(sent().slice(-2)).toEqual(['close', 'open']);

    // Everything the page can ask for meanwhile.
    const before = sent().length;
    const empty = { lines: [], total: 0 };
    expect(await request({ of: 'output', from: 0, count: 3 })).toMatchObject(empty);
    expect(await request({ of: 'input', from: 0, count: 3 })).toMatchObject(empty);
    await bus.publish(query, { filter: [], planId: 'p1' });
    await bus.publish(fileOpened, { ...small, id: 'next' });
    const seen = tries;
    await vi.waitFor(() => expect(tries).toBeGreaterThan(seen));
    expect(sent()).toHaveLength(before);

    dir.refuse = undefined;
    await vi.waitFor(() =>
      expect(values(parseCheckpoint).at(-1)).toMatchObject({ id: 'next', offset: 24 }),
    );
    // The held file's output is closed before the next one opens, too.
    expect(sent().slice(before, before + 2)).toEqual(['close', 'open']);
  });

  it('publishes failed when the worker can’t load the engine remote’s serveWriter', async () => {
    const port = fakeWriterPort(fakeDirectory());
    const { bus, values } = memoryBus();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stops.push(startEngine(bus, { writer: () => port }).stop);
    port.failLoad('the engine remote has no serveWriter on ./Engine');
    await bus.publish(fileOpened, small);
    await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('failed'));
    error.mockRestore();
  });

  it('starts a new writer worker on the next open after one failed, so opening again starts over', async () => {
    const dir = fakeDirectory();
    const ports = [fakeWriterPort(dir, { loadFails: true }), fakeWriterPort(dir)];
    let started = 0;
    const { bus, values } = memoryBus();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stops.push(
      startEngine(bus, {
        writer: () => {
          const port = ports[started] ?? expect.fail('a third writer');
          started += 1;
          return port;
        },
      }).stop,
    );
    await bus.publish(fileOpened, small);
    await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('failed'));
    await bus.publish(fileOpened, { ...small, id: 'w2' });
    await vi.waitFor(() => expect(values(parseCheckpoint).at(-1)?.offset).toBe(24));
    expect(values(parseProgress).at(-1)).not.toHaveProperty('blocked');
    expect(started).toBe(2);
    // The failed worker is ended.
    expect(ports[0]?.terminated).toBe(true);
    expect(new TextDecoder().decode(dir.files.get('w2.ndjson'))).toBe(
      '{"a":1}\n{"a":2}\n{"a":3}\n',
    );
    error.mockRestore();
  });

  it('removes the output file of a writer that crashed mid-parse when the next file opens', async () => {
    const dir = fakeDirectory();
    // The first worker dies on its third call: an open, an append, then this.
    const ports = [fakeWriterPort(dir, { crashAfter: 2 }), fakeWriterPort(dir)];
    let started = 0;
    const { bus, values } = memoryBus();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stops.push(
      startEngine(bus, {
        publishEveryMs: 0,
        writer: () => {
          const port = ports[started] ?? expect.fail('a third writer');
          started += 1;
          return port;
        },
      }).stop,
    );
    await bus.publish(fileOpened, { ...opened, id: 'crashed' });
    await vi.waitFor(() => expect(values(parseProgress).at(-1)?.blocked).toBe('failed'));
    expect(dir.files.has('crashed.ndjson')).toBe(true);
    await bus.publish(fileOpened, small);
    await vi.waitFor(() => expect(values(parseCheckpoint).at(-1)?.offset).toBe(24));
    expect([...dir.files.keys()]).toEqual(['w1.ndjson']);
    error.mockRestore();
  });

  describe('when the worker dies after the parse (isoloop/web#450)', () => {
    const outputPage = { of: 'output', from: 0, count: 3 } as const;
    const inputPage = { of: 'input', from: 0, count: 3 } as const;
    const lines = ['{"a":1}', '{"a":2}', '{"a":3}'];

    it.each([
      ['with an error', (port: ReturnType<typeof fakeWriterPort>) => port.fail('out of memory')],
      ['with no event', (port: ReturnType<typeof fakeWriterPort>) => port.end()],
    ])('says `failed` once an output page is asked for, %s', async (_how, die) => {
      const { ports, request, open, blocked } = await parsedThrough(fakeDirectory());
      die(ports[0]);
      expect(await request(outputPage)).toMatchObject({ lines: [], total: 0 });
      await vi.waitFor(() => expect(blocked()).toHaveLength(1));
      expect(blocked()[0]).toMatchObject({ id: 'w1', bytes: 24, lines: 3, blocked: 'failed' });
      // Asked again it says no more, and the input still pages.
      await request(outputPage);
      expect(await request(inputPage)).toMatchObject({ lines });
      expect(blocked()).toHaveLength(1);
      // Opening the file again starts over, through a new writer.
      await open('w2');
      expect(await request(outputPage)).toMatchObject({ lines, total: 3 });
      expect(blocked()).toHaveLength(1);
    });

    it.each([
      ['plain', { filter: [] }, lines],
      ['aggregate', { aggregate: { n: { fn: 'count' as const } } }, ['{"n":3}']],
    ])(
      'says `failed` when a new plan comes first (%s), and the next open runs it',
      async (_what, plan, rebuilt) => {
        const { bus, ports, request, open, blocked } = await parsedThrough(fakeDirectory());
        ports[0].end();
        await bus.publish(query, { ...plan, planId: 'p2' });
        // No output page is asked for: the plan's own slice meets the loss.
        await vi.waitFor(() => expect(blocked()).toHaveLength(1));
        expect(blocked()[0]).toMatchObject({ id: 'w1', blocked: 'failed' });
        await open('w2');
        expect(await request(outputPage)).toMatchObject({ lines: rebuilt });
        expect(blocked()).toHaveLength(1);
      },
    );

    it('answers a page the worker had when it died with no event', async () => {
      const dir = fakeDirectory();
      const { ports, request, blocked } = await parsedThrough(dir);
      const page = request(outputPage);
      await Promise.resolve();
      ports[0].end();
      expect(await page).toMatchObject({ lines: [], total: 0 });
      await vi.waitFor(() => expect(blocked()).toHaveLength(1));
    });

    it('stops nothing when a page fails and the worker lives, as under another tab’s hold', async () => {
      const dir = fakeDirectory();
      const { request, blocked } = await parsedThrough(dir);
      dir.refuse = () => new DOMException('taken', 'NoModificationAllowedError');
      expect(await request(outputPage)).toMatchObject({ lines: [], total: 0 });
      dir.refuse = undefined;
      expect(await request(outputPage)).toMatchObject({ lines, total: 3 });
      expect(blocked()).toEqual([]);
    });

    const count = { n: { fn: 'count' as const } };
    it.each<[string, QueryPlan, 'fail' | 'end']>([
      ['a count, with an error', { aggregate: count }, 'fail'],
      ['a count, with no event', { aggregate: count }, 'end'],
      ['a count by a field', { aggregate: count, groupBy: ['a'] }, 'end'],
      ['a plain plan', { filter: [] }, 'end'],
    ])(
      'has no output lines for a plan that ran into the loss: %s (isoloop/web#503)',
      async (_what, plan, how) => {
        const { bus, ports, request, blocked } = await parsedThrough(fakeDirectory());
        if (how === 'fail') ports[0].fail('out of memory');
        else ports[0].end();
        await bus.publish(query, { ...plan, planId: 'p1' });
        await vi.waitFor(() => expect(blocked()).toHaveLength(1));
        expect(await request(outputPage)).toMatchObject({ lines: [], total: 0 });
        expect(await request(inputPage)).toMatchObject({ lines });
      },
    );

    it('says nothing under an aggregate, whose groups the engine keeps', async () => {
      const { bus, ports, request, values, blocked } = await parsedThrough(fakeDirectory());
      await bus.publish(query, { aggregate: { n: { fn: 'count' } }, planId: 'p1' });
      await vi.waitFor(() =>
        expect(values(parseProgress).at(-1)).toMatchObject({ planId: 'p1', outputBytes: 24 }),
      );
      ports[0].end();
      expect(await request(outputPage)).toMatchObject({ lines: ['{"n":3}'], total: 1 });
      expect(blocked()).toEqual([]);
    });

    it('says nothing while the output is in memory, which outlives the worker', async () => {
      const { bus, ports, request, blocked } = await parsedThrough(undefined);
      ports[0].end();
      expect(await request(outputPage)).toMatchObject({ lines, total: 3 });
      await bus.publish(query, { aggregate: { n: { fn: 'count' } }, planId: 'p1' });
      await vi.waitFor(async () =>
        expect(await request(outputPage)).toMatchObject({ lines: ['{"n":3}'], total: 1 }),
      );
      expect(blocked()).toEqual([]);
    });
  });

  it('runs a query without the text it was typed as (isoloop/web#539)', async () => {
    const { bus } = memoryBus();
    const engine = createTsEngine({ openOutput: async () => createMemoryOutput() });
    const ran = vi.spyOn(engine, 'query');
    stops.push(startEngine(bus, { createEngine: () => engine }).stop);
    await bus.publish(fileOpened, small);
    await bus.publish(query, { map: ['a'], planId: 'p1', text: '| fields a' }, { key: CURRENT });
    await vi.waitFor(() => expect(ran).toHaveBeenCalled());
    expect(ran.mock.calls).toEqual([[{ map: ['a'] }]]);
  });

  it('keeps the output in memory where the worker has no OPFS (decision 28)', async () => {
    const { bus, values, request } = memoryBus();
    stops.push(startEngine(bus, { writer: () => fakeWriterPort(undefined) }).stop);
    await bus.publish(fileOpened, small);
    await vi.waitFor(() => expect(values(parseCheckpoint).at(-1)?.offset).toBe(24));
    expect(await request({ of: 'output', from: 0, count: 1 })).toMatchObject({
      lines: ['{"a":1}'],
      total: 3,
    });
  });
});

/** The engine on a bus whose third `parse.progress` publish waits for `release`, then rejects. */
function refusing() {
  const fake = memoryBus();
  const inFlight = gate();
  const release = gate();
  let sent = 0;
  const bus: EditorBus = {
    ...fake.bus,
    publish: async (topic, value, opts) => {
      if (topic.name === parseProgress.name && (sent += 1) === 3) {
        inFlight.open();
        await release.opened;
        throw new Error('the bus refused the publish');
      }
      return fake.bus.publish(topic, value, opts);
    },
  };
  const { counted, create } = countingOpens();
  stops.push(startEngine(bus, { publishEveryMs: 0, createEngine: create }).stop);
  const stopped = () =>
    vi.waitFor(() => expect(fake.values(parseProgress).at(-1)?.blocked).toBe('failed'), PARSE);
  return { ...fake, inFlight, release, counted, stopped };
}

describe('a publish that fails (isoloop/web#435)', () => {
  it('leaves the output empty after the stop when a plan was applied while the publish was pending', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { bus, request, inFlight, release, stopped } = refusing();
    await bus.publish(fileOpened, opened);
    await inFlight.opened;
    const before = await request({ of: 'output', from: 0, count: 3 });
    expect(before.lines).toHaveLength(3);
    await bus.publish(query, { ...PLANS['count'], planId: 'p1' }, { key: CURRENT });
    release.open();
    await stopped();
    // Accepted: the plan is applied, and no slice runs to make its output.
    expect(await request({ of: 'output', from: 0, count: 3 })).toEqual({
      of: 'output',
      from: 0,
      lines: [],
      cut: [],
      total: 0,
    });
    // The input still pages.
    expect((await request({ of: 'input', from: 0, count: 3 })).lines).toHaveLength(3);
  });

  it("doesn't open the file again for a checkpoint ahead of the parse that arrives after the stop", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { checkpoint } = await stoppedPast(0.5);
    const { bus, values, inFlight, release, counted, stopped } = refusing();
    await bus.publish(fileOpened, opened);
    await inFlight.opened;
    release.open();
    await stopped();
    const published = values(parseProgress).length;
    expect(checkpoint.offset).toBeGreaterThan(lastOf(values(parseProgress)).bytes);
    await bus.publish(parseCheckpoint, checkpoint, { key: CURRENT });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(counted.opens).toBe(1);
    expect(values(parseProgress)).toHaveLength(published);
    expect(lastOf(values(parseProgress)).blocked).toBe('failed');
  });
});
