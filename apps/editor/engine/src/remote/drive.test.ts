// The parse loop with no bus (decisions 8 and 68), as the native builds run
// it: the same stamping the Isoloop build publishes, and the same over
// `postMessage` in a worker (`serveEngine` and `engineClient`).
import { BLOCK_MS, busy, ERRORS_PER_FILE } from 'editor-contracts';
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
import type { Engine } from '../contract/engine.ts';
import { createTsEngine } from '../ts/ts-engine.ts';
import { driveEngine, type DriverState } from './drive.ts';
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
    expect(await output()).toMatchObject({ lines: [], total: 0 });
    await driver.stop();
    error.mockRestore();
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
