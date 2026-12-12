import { readFileSync } from 'node:fs';
import type { IsolateManifest, KernelEvents } from '@isoloop/host';
import { parseProgress, resultsPage } from 'editor-contracts';
import type { EditorBus } from 'editor-contracts/bus';
import { EDITOR_GRANTS, ENGINE_GRANTS } from 'editor-contracts/grants';
import { describe, expect, it, vi } from 'vitest';
import type { MainThreadRemotes } from './main-thread.ts';
import { modesFrom, type Modes } from './mode.ts';
import { startParts, type PartsKernel, type Stop } from './parts.ts';
import { PREACT_VERSION } from './preact.ts';
import type { RemoteName } from './remotes.ts';

type Failed = KernelEvents['isolate:failed'];

/**
 * A kernel that keeps ids as `@isoloop/host` does: `stop` frees the id before
 * it returns and throws for an unknown one, a handle's `stop` stops whatever
 * isolate has its id now, and `spawn` throws at once for an id in use.
 */
const hostLikeKernel = (opts: { failOnSpawn?: Failed; throwOnSpawn?: Error } = {}) => {
  const live = new Map<string, IsolateManifest>();
  const spawned: IsolateManifest[] = [];
  const stopped: string[] = [];
  /** Every stop asked for, including one for an unknown id. */
  const stopCalls: string[] = [];
  const listeners = new Set<(e: Failed) => void>();
  const emit = (e: Failed): void => {
    for (const fn of listeners) fn(e);
  };
  const stop = (id: string): Promise<void> => {
    stopCalls.push(id);
    if (!live.has(id)) throw new Error(`Unknown isolate "${id}"`);
    live.delete(id);
    stopped.push(id);
    return Promise.resolve();
  };
  const kernel: PartsKernel = {
    spawn: (m) => {
      if (opts.throwOnSpawn) throw opts.throwOnSpawn;
      if (live.has(m.id)) throw new Error(`Isolate "${m.id}" already exists`);
      live.set(m.id, m);
      spawned.push(m);
      // As a kernel that marks the isolate failed before `spawn` returns.
      if (opts.failOnSpawn) emit(opts.failOnSpawn);
      return { stop: () => stop(m.id) };
    },
    on: (_event, fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    publish: vi.fn(() => Promise.resolve()),
    subscribe: () => () => {},
    request: () => Promise.reject(new Error('nothing answers in this test')),
    watch: () => () => {},
  };
  return { kernel, live, spawned, stopped, stopCalls, listeners, emit };
};

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stand-in the parts only pass on
const surface = {} as Element;

const ISOLATES: Modes = { editor: 'isolate', engine: 'isolate' };
const ON_MAIN: Modes = { editor: 'main', engine: 'main' };

const noRemotes = (): Promise<MainThreadRemotes> =>
  Promise.reject(new Error('the main thread loads nothing for an isolate'));

/** Main-thread remotes whose load waits for `settle`, and records what each part started on. */
const slowRemotes = () => {
  const started: { part: RemoteName; bus: EditorBus; surface?: Element }[] = [];
  const stopped: RemoteName[] = [];
  const pending: (() => void)[] = [];
  const startOf =
    (part: RemoteName): Stop =>
    () => {
      stopped.push(part);
    };
  const exposed: Record<string, unknown> = {
    'engine/Engine': {
      startEngine: (bus: EditorBus) => {
        started.push({ part: 'engine', bus });
        return startOf('engine');
      },
    },
    'editor/Editor': {
      mountEditor: (el: Element, bus: EditorBus) => {
        started.push({ part: 'editor', bus, surface: el });
        return startOf('editor');
      },
    },
  };
  const remotes = (): Promise<MainThreadRemotes> =>
    Promise.resolve({
      load: <T>(remote: string, expose: string): Promise<T> =>
        new Promise<T>((resolve) => {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as the federation runtime types it
          pending.push(() => resolve(exposed[`${remote}/${expose}`] as T));
        }),
    });
  /** Lets every load asked for so far finish. */
  const settle = async (): Promise<void> => {
    await vi.waitFor(() => expect(pending.length).toBeGreaterThan(0));
    for (const done of pending.splice(0)) done();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { remotes, started, stopped, settle };
};

/** Lets queued promise callbacks run. */
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const field = (file: string, ...path: string[]): unknown =>
  path.reduce<unknown>(
    (v, k) => (typeof v === 'object' && v !== null ? Reflect.get(v, k) : undefined),
    JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')),
  );

describe('modesFrom', () => {
  it('runs both remotes as isolates by default, and on the main thread when asked', () => {
    expect(modesFrom(new URLSearchParams(''))).toEqual({ editor: 'isolate', engine: 'isolate' });
    expect(modesFrom(new URLSearchParams('editor=main&engine=main'))).toEqual({
      editor: 'main',
      engine: 'main',
    });
    expect(modesFrom(new URLSearchParams('editor=Main&engine=worker'))).toEqual({
      editor: 'isolate',
      engine: 'isolate',
    });
  });
});

describe('the parts as isolates', () => {
  it('spawn through mf:, each in its own remote’s pool, with its grants, before startParts returns', () => {
    const { kernel, spawned } = hostLikeKernel();
    startParts(kernel, ISOLATES, surface, noRemotes, vi.fn());
    expect(spawned).toEqual([
      { id: 'engine', src: 'mf:engine/Engine.isolate', grants: ENGINE_GRANTS, pool: 'engine' },
      {
        id: 'editor',
        src: 'mf:editor/Editor.isolate',
        surface,
        grants: EDITOR_GRANTS,
        pool: 'editor',
      },
    ]);
  });

  it('report their own `failed` event, with the last crash’s message, as their own part', () => {
    const { kernel, emit } = hostLikeKernel();
    const onFail = vi.fn();
    startParts(kernel, ISOLATES, surface, noRemotes, onFail);
    emit({ id: 'engine', reason: 'error', message: 'remote "engine" unreachable', pool: 'engine' });
    expect(onFail).toHaveBeenCalledExactlyOnceWith(
      'engine',
      new Error('remote "engine" unreachable'),
    );
  });

  it('hear a failure the kernel reports before `spawn` returns', () => {
    const { kernel } = hostLikeKernel({
      failOnSpawn: { id: 'engine', reason: 'spawn_failed', message: 'no worker' },
    });
    const onFail = vi.fn();
    startParts(
      kernel,
      { editor: 'main', engine: 'isolate' },
      surface,
      slowRemotes().remotes,
      onFail,
    );
    expect(onFail).toHaveBeenCalledExactlyOnceWith('engine', new Error('no worker'));
  });

  it('listen while running, then stop both and stop listening when stopped', async () => {
    const { kernel, live, stopped, listeners, emit } = hostLikeKernel();
    const onFail = vi.fn();
    const stop = startParts(kernel, ISOLATES, surface, noRemotes, onFail);
    expect(listeners.size).toBe(2);
    stop();
    expect(stopped).toEqual(['engine', 'editor']);
    expect(live.size).toBe(0);
    expect(listeners.size).toBe(0);
    emit({ id: 'engine', reason: 'error', message: 'late' });
    await flush();
    expect(onFail).not.toHaveBeenCalled();
  });

  it('stop listening when `spawn` throws, and say why that part didn’t start', () => {
    const thrown = new Error('invalid_manifest');
    const { kernel, listeners } = hostLikeKernel({ throwOnSpawn: thrown });
    const subscribed: number[] = [];
    const on = kernel.on.bind(kernel);
    kernel.on = (event, fn) => {
      const off = on(event, fn);
      subscribed.push(listeners.size);
      return off;
    };
    const onFail = vi.fn();
    startParts(
      kernel,
      { editor: 'main', engine: 'isolate' },
      surface,
      slowRemotes().remotes,
      onFail,
    );
    expect(subscribed).toEqual([1]);
    expect(listeners.size).toBe(0);
    expect(onFail).toHaveBeenCalledExactlyOnceWith('engine', thrown);
  });
});

describe('the parts on the main thread', () => {
  it('load ./Engine and ./Editor and start them with the kernel as their bus', async () => {
    const { kernel, spawned } = hostLikeKernel();
    const main = slowRemotes();
    startParts(kernel, ON_MAIN, surface, main.remotes, vi.fn());
    await main.settle();
    expect(spawned).toEqual([]);
    expect(main.started.map(({ part, surface: el }) => ({ part, surface: el }))).toEqual([
      { part: 'engine', surface: undefined },
      { part: 'editor', surface },
    ]);
    // Both get one bus over the kernel; its respond answers nothing yet (A7).
    const [engine, editor] = main.started;
    expect(engine?.bus).toBe(editor?.bus);
    await engine?.bus.publish(parseProgress, {
      bytes: 0,
      lines: 0,
      outputBytes: 0,
      outputLines: 0,
      ms: 0,
      reparsedBytes: 0,
    });
    expect(kernel.publish).toHaveBeenCalledOnce();
    expect(() =>
      engine?.bus.respond(resultsPage, () => ({
        of: 'input' as const,
        from: 0,
        lines: [],
        cut: [],
        total: 0,
      }))(),
    ).not.toThrow();
  });

  it('say which part didn’t load, so the shell can say why', async () => {
    const { kernel } = hostLikeKernel();
    const onFail = vi.fn();
    const unreachable = new Error('remote "editor" unreachable');
    startParts(
      kernel,
      { editor: 'main', engine: 'isolate' },
      surface,
      async () => ({ load: () => Promise.reject(unreachable) }),
      onFail,
    );
    await vi.waitFor(() => expect(onFail).toHaveBeenCalledOnce());
    expect(onFail).toHaveBeenCalledWith('editor', unreachable);
  });

  it('never start a part that loads after the stop', async () => {
    const { kernel } = hostLikeKernel();
    const main = slowRemotes();
    const stop = startParts(kernel, ON_MAIN, surface, main.remotes, vi.fn());
    stop();
    await main.settle();
    expect(main.started).toEqual([]);
  });
});

describe('a stop and a start right after, as React’s StrictMode runs an effect', () => {
  it('leave both isolates running, with no failure', async () => {
    const { kernel, live, spawned } = hostLikeKernel();
    const onFail = vi.fn();
    const first = startParts(kernel, ISOLATES, surface, noRemotes, onFail);
    first();
    startParts(kernel, ISOLATES, surface, noRemotes, onFail);
    await flush();
    expect(spawned.map((m) => m.id)).toEqual(['engine', 'editor', 'engine', 'editor']);
    expect([...live.keys()]).toEqual(['engine', 'editor']);
    expect(onFail).not.toHaveBeenCalled();
  });

  it('leave one editor and one engine on the main thread, from the second start', async () => {
    const { kernel } = hostLikeKernel();
    const main = slowRemotes();
    const onFail = vi.fn();
    const first = startParts(kernel, ON_MAIN, surface, main.remotes, onFail);
    first();
    startParts(kernel, ON_MAIN, surface, main.remotes, onFail);
    await main.settle();
    expect(main.started.map((s) => s.part)).toEqual(['engine', 'editor']);
    expect(main.stopped).toEqual([]);
    expect(onFail).not.toHaveBeenCalled();
  });
});

describe('stopping twice', () => {
  it('stops each isolate once', async () => {
    const { kernel, stopped, stopCalls } = hostLikeKernel();
    const stop = startParts(kernel, ISOLATES, surface, noRemotes, vi.fn());
    stop();
    expect(() => stop()).not.toThrow();
    await flush();
    expect(stopCalls).toEqual(['engine', 'editor']);
    expect(stopped).toEqual(['engine', 'editor']);
  });

  it('stops each main-thread part once', async () => {
    const { kernel } = hostLikeKernel();
    const main = slowRemotes();
    const stop = startParts(kernel, ON_MAIN, surface, main.remotes, vi.fn());
    await main.settle();
    stop();
    stop();
    expect(main.stopped).toEqual(['engine', 'editor']);
  });
});

describe('Preact', () => {
  it('is one exact version in the shell and the editor remote (decision 60)', () => {
    expect(field('../package.json', 'dependencies', 'preact')).toBe('catalog:preact');
    expect(field('../../editor/package.json', 'dependencies', 'preact')).toBe('catalog:preact');
    expect(field('../node_modules/preact/package.json', 'version')).toBe(PREACT_VERSION);
    expect(field('../../editor/node_modules/preact/package.json', 'version')).toBe(PREACT_VERSION);
  });
});
