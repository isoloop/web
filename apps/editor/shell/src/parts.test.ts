import { readFileSync } from 'node:fs';
import type { IsolateManifest, KernelEvents } from '@isoloop/host';
import { EDITOR_GRANTS, ENGINE_GRANTS } from 'editor-contracts/grants';
import { describe, expect, it, vi } from 'vitest';
import type { MainThreadRemotes } from './main-thread.ts';
import { modesFrom } from './mode.ts';
import { startEditor, startEngine, startParts, type PartsKernel } from './parts.ts';
import { PREACT_VERSION } from './preact.ts';

type Failed = KernelEvents['isolate:failed'];

const fakeKernel = (
  opts: { failOnSpawn?: Failed; throwOnSpawn?: Error } = {},
): {
  kernel: PartsKernel;
  spawned: IsolateManifest[];
  stopped: string[];
  listeners: Set<(e: Failed) => void>;
  emit: (e: Failed) => void;
} => {
  const spawned: IsolateManifest[] = [];
  const stopped: string[] = [];
  const listeners = new Set<(e: Failed) => void>();
  const emit = (e: Failed): void => {
    for (const fn of listeners) fn(e);
  };
  const kernel: PartsKernel = {
    spawn: (m) => {
      if (opts.throwOnSpawn) throw opts.throwOnSpawn;
      spawned.push(m);
      // As a kernel that marks the isolate failed before `spawn` returns.
      if (opts.failOnSpawn) emit(opts.failOnSpawn);
      return {
        stop: () => {
          stopped.push(m.id);
          return Promise.resolve();
        },
      };
    },
    on: (_event, fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    publish: () => Promise.resolve(),
    watch: () => () => {},
  };
  return { kernel, spawned, stopped, listeners, emit };
};

const noFailure = (e: Error): never => {
  throw e;
};

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stand-in the parts only pass on
const surface = {} as Element;

const noRemotes = (): Promise<MainThreadRemotes> =>
  Promise.reject(new Error('the main thread loads nothing for an isolate'));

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
  it('load through mf:, each in its own remote’s pool, with its grants', async () => {
    const { kernel, spawned } = fakeKernel();
    await startEngine(kernel, 'isolate', noRemotes, noFailure);
    await startEditor(kernel, 'isolate', surface, noRemotes, noFailure);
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

  it('report their own `failed` event, with the last crash’s message, and no other isolate’s', async () => {
    const { kernel, emit } = fakeKernel();
    const engine = vi.fn<(e: Error) => void>();
    const editor = vi.fn<(e: Error) => void>();
    await startEngine(kernel, 'isolate', noRemotes, engine);
    await startEditor(kernel, 'isolate', surface, noRemotes, editor);
    emit({ id: 'engine', reason: 'error', message: 'remote "engine" unreachable', pool: 'engine' });
    expect(engine).toHaveBeenCalledExactlyOnceWith(new Error('remote "engine" unreachable'));
    expect(editor).not.toHaveBeenCalled();
  });

  it('hear a failure the kernel reports before `spawn` returns', async () => {
    const { kernel } = fakeKernel({
      failOnSpawn: { id: 'engine', reason: 'spawn_failed', message: 'no worker' },
    });
    const failed = vi.fn<(e: Error) => void>();
    await startEngine(kernel, 'isolate', noRemotes, failed);
    expect(failed).toHaveBeenCalledExactlyOnceWith(new Error('no worker'));
  });

  it('stop the isolate and stop listening when stopped', async () => {
    const { kernel, stopped, listeners, emit } = fakeKernel();
    const failed = vi.fn<(e: Error) => void>();
    const stop = await startEngine(kernel, 'isolate', noRemotes, failed);
    stop();
    expect(stopped).toEqual(['engine']);
    expect(listeners.size).toBe(0);
    emit({ id: 'engine', reason: 'error', message: 'late' });
    expect(failed).not.toHaveBeenCalled();
  });

  it('stop listening when `spawn` throws, and reject with its error', async () => {
    const thrown = new Error('invalid_manifest');
    const { kernel, listeners } = fakeKernel({ throwOnSpawn: thrown });
    await expect(startEditor(kernel, 'isolate', surface, noRemotes, noFailure)).rejects.toBe(
      thrown,
    );
    expect(listeners.size).toBe(0);
  });
});

describe('the parts on the main thread', () => {
  it('load ./Engine and ./Editor and give them the kernel as their bus', async () => {
    const { kernel, spawned } = fakeKernel();
    const start = vi.fn(() => () => {});
    const mount = vi.fn(() => () => {});
    const exposed: Record<string, unknown> = {
      'engine/Engine': { startEngine: start },
      'editor/Editor': { mountEditor: mount },
    };
    const remotes = async (): Promise<MainThreadRemotes> => ({
      load: <T>(remote: string, expose: string): Promise<T> =>
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as the federation runtime types it
        Promise.resolve(exposed[`${remote}/${expose}`] as T),
    });
    await startEngine(kernel, 'main', remotes, noFailure);
    await startEditor(kernel, 'main', surface, remotes, noFailure);
    expect(spawned).toEqual([]);
    expect(start).toHaveBeenCalledWith(kernel);
    expect(mount).toHaveBeenCalledWith(surface, kernel);
  });

  it('reject when the remote doesn’t load, so the shell can say why', async () => {
    const { kernel } = fakeKernel();
    const unreachable = new Error('remote "engine" unreachable');
    const remotes = async (): Promise<MainThreadRemotes> => ({
      load: () => Promise.reject(unreachable),
    });
    await expect(startEngine(kernel, 'main', remotes, noFailure)).rejects.toBe(unreachable);
  });
});

describe('both parts, as the shell starts them', () => {
  it('stop both isolates, and hear no failure after', async () => {
    const { kernel, stopped, emit } = fakeKernel();
    const onFail = vi.fn();
    const stop = startParts(kernel, modesFrom(new URLSearchParams('')), surface, noRemotes, onFail);
    stop();
    await vi.waitFor(() => expect(stopped.toSorted()).toEqual(['editor', 'engine']));
    emit({ id: 'engine', reason: 'error', message: 'late' });
    expect(onFail).not.toHaveBeenCalled();
  });

  it('stop a main-thread part that was still loading, once it has loaded', async () => {
    const { kernel } = fakeKernel();
    const unmount = vi.fn();
    const loading: { resolve?: (remotes: MainThreadRemotes) => void } = {};
    const remotes = (): Promise<MainThreadRemotes> =>
      new Promise((resolve) => {
        loading.resolve = resolve;
      });
    const stop = startParts(
      kernel,
      { editor: 'main', engine: 'isolate' },
      surface,
      remotes,
      vi.fn(),
    );
    stop();
    expect(unmount).not.toHaveBeenCalled();
    loading.resolve?.({
      load: <T>(): Promise<T> =>
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as the federation runtime types it
        Promise.resolve({ mountEditor: () => unmount } as T),
    });
    await vi.waitFor(() => expect(unmount).toHaveBeenCalledOnce());
  });

  it('say which part didn’t start, in either mode', async () => {
    const { kernel, emit } = fakeKernel();
    const onFail = vi.fn();
    const unreachable = new Error('remote "editor" unreachable');
    startParts(
      kernel,
      { editor: 'main', engine: 'isolate' },
      surface,
      async () => ({ load: () => Promise.reject(unreachable) }),
      onFail,
    );
    emit({ id: 'engine', reason: 'error', message: 'not an ES module entry' });
    await vi.waitFor(() => expect(onFail).toHaveBeenCalledTimes(2));
    expect(onFail).toHaveBeenCalledWith('engine', new Error('not an ES module entry'));
    expect(onFail).toHaveBeenCalledWith('editor', unreachable);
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
