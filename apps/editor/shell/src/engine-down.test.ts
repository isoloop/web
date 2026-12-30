import { parseProgress, type Progress } from 'editor-contracts';
import { describe, expect, it, vi } from 'vitest';
import { watchEngineDown, type DownKernel } from './engine-down.ts';

const START: Progress = {
  bytes: 0,
  lines: 0,
  outputBytes: 0,
  outputLines: 0,
  ms: 0,
  reparsedBytes: 0,
};
const of = (id: string, bytes: number, more: Partial<Progress> = {}): Progress => ({
  ...START,
  id,
  size: 100,
  bytes,
  ...more,
});

/**
 * A kernel with `parse.progress` as its bus keeps it, the last record only.
 * The page's standing subscription hears a record once `deliver` runs, as
 * one still on its way; a new subscription reads the bus. With `keeps` the
 * bus takes the page's own records too.
 */
function fakeKernel(keeps = false) {
  let retained: Progress | undefined;
  const subs: ((r: { value: Progress }) => void)[] = [];
  const failed = new Set<(e: { id: string }) => void>();
  const crashes = new Set<() => void>();
  const published: Progress[] = [];
  const kernel = {
    subscribe(topic: unknown, fn: (r: { value: Progress }) => void, opts?: { from?: unknown }) {
      expect(topic).toBe(parseProgress);
      expect(opts).toEqual({ from: 'earliest' });
      subs.push(fn);
      const now = retained;
      queueMicrotask(() => now && subs.includes(fn) && fn({ value: now }));
      return () => void subs.splice(subs.indexOf(fn), 1);
    },
    publish: vi.fn(async (_topic: unknown, value: Progress) => {
      published.push(value);
      if (!keeps) return;
      retained = value;
      for (const fn of subs) fn({ value });
    }),
    on(event: string, fn: (e?: unknown) => void) {
      const set: Set<(e: { id: string }) => void> = event === 'bus:crash' ? crashes : failed;
      expect(['bus:crash', 'isolate:failed']).toContain(event);
      set.add(fn);
      return () => set.delete(fn);
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake has the calls the watch makes
    kernel: kernel as unknown as DownKernel,
    publish: kernel.publish,
    published,
    /** The engine publishes; `heard` false leaves it on its way to the page. */
    engine(value: Progress, heard = true) {
      retained = value;
      if (heard) for (const fn of subs) fn({ value });
    },
    async fail(id = 'engine') {
      for (const fn of failed) fn({ id });
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    /** The bus restarts, with an empty topic. */
    crashBus() {
      retained = undefined;
      for (const fn of crashes) fn();
    },
    open: () => subs.length + failed.size + crashes.size,
  };
}

describe('watchEngineDown (isoloop/web#526)', () => {
  it('repeats the engine’s last record with `engine_down`, once', async () => {
    const k = fakeKernel();
    watchEngineDown(k.kernel, parseProgress);
    const last = of('f1', 60, { planId: 'p', aggregate: true, outputBytes: 40, outputLines: 1 });
    k.engine(last);
    await k.fail('editor');
    expect(k.published).toEqual([]);
    await k.fail();
    expect(k.published).toEqual([{ ...last, blocked: 'engine_down' }]);
  });

  it('reads the bus, so a record still on its way to the page counts', async () => {
    const k = fakeKernel();
    watchEngineDown(k.kernel, parseProgress);
    k.engine(of('f1', 60, { planId: 'p' }));
    const late = of('f2', 10, { planId: 'q', aggregate: true });
    k.engine(late, false);
    await k.fail();
    expect(k.published).toEqual([{ ...late, blocked: 'engine_down' }]);
  });

  it('repeats the last record that named a file when a restarted engine only said it’s up', async () => {
    const k = fakeKernel();
    watchEngineDown(k.kernel, parseProgress);
    k.engine(of('f1', 60, { aggregate: true }));
    k.engine(START);
    await k.fail();
    expect(k.published).toEqual([of('f1', 60, { aggregate: true, blocked: 'engine_down' })]);
  });

  it('replaces a stop’s code', async () => {
    const stopped = fakeKernel();
    watchEngineDown(stopped.kernel, parseProgress);
    stopped.engine(of('f1', 60, { blocked: 'failed' }));
    await stopped.fail();
    expect(stopped.published).toEqual([of('f1', 60, { blocked: 'engine_down' })]);
  });

  it('repeats the engine’s first record when none named a file, also after a bus restart (isoloop/web#546)', async () => {
    const k = fakeKernel(true);
    watchEngineDown(k.kernel, parseProgress);
    k.engine(START);
    await k.fail();
    const down = { ...START, blocked: 'engine_down' };
    expect(k.published).toEqual([down]);
    k.crashBus();
    expect(k.published).toEqual([down, down]);
  });

  it('says nothing for an engine that never published a record', async () => {
    const k = fakeKernel(true);
    watchEngineDown(k.kernel, parseProgress);
    await k.fail();
    k.crashBus();
    expect(k.published).toEqual([]);
  });

  it('names the file last when the page hears of it only as the engine goes down on a new bus', async () => {
    const k = fakeKernel();
    watchEngineDown(k.kernel, parseProgress);
    k.engine(START);
    k.crashBus();
    k.engine(of('f1', 10), false);
    await k.fail();
    expect(k.published).toEqual([
      { ...START, blocked: 'engine_down' },
      of('f1', 10, { blocked: 'engine_down' }),
    ]);
  });

  it('says it again after a bus restart, only once the engine is down (isoloop/web#517)', async () => {
    const k = fakeKernel(true);
    watchEngineDown(k.kernel, parseProgress);
    const last = of('f1', 60, { planId: 'p', aggregate: true });
    k.engine(last);
    k.crashBus();
    expect(k.published).toEqual([]);
    k.engine(last);
    await k.fail();
    const down = { ...last, blocked: 'engine_down' };
    expect(k.published).toEqual([down]);
    k.crashBus();
    expect(k.published).toEqual([down, down]);
  });

  it('says it when the bus lost the engine’s last record before the engine went down', async () => {
    const k = fakeKernel(true);
    watchEngineDown(k.kernel, parseProgress);
    k.engine(of('f1', 60, { planId: 'p' }));
    k.crashBus();
    await k.fail();
    expect(k.published).toEqual([of('f1', 60, { planId: 'p', blocked: 'engine_down' })]);
    // One the engine sent the new bus that the page hadn't heard is said instead.
    const late = fakeKernel();
    watchEngineDown(late.kernel, parseProgress);
    late.engine(of('f1', 60));
    late.crashBus();
    late.engine(of('f1', 80), false);
    await late.fail();
    expect(late.published.at(-1)).toEqual(of('f1', 80, { blocked: 'engine_down' }));
  });

  it('logs a publish the bus refuses, and stops listening when told', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const k = fakeKernel();
    const stop = watchEngineDown(k.kernel, parseProgress);
    k.engine(of('f1', 60));
    k.publish.mockRejectedValueOnce(new Error('bus_unavailable'));
    await k.fail();
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
    stop();
    expect(k.open()).toBe(0);
  });
});
