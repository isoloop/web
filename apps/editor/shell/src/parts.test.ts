import { readFileSync } from 'node:fs';
import type { IsolateManifest } from '@isoloop/host';
import { EDITOR_GRANTS, ENGINE_GRANTS } from 'editor-contracts/grants';
import { describe, expect, it, vi } from 'vitest';
import type { MainThreadRemotes } from './main-thread.ts';
import { modesFrom } from './mode.ts';
import { startEditor, startEngine, type PartsKernel } from './parts.ts';
import { PREACT_VERSION } from './preact.ts';

const fakeKernel = (): { kernel: PartsKernel; spawned: IsolateManifest[] } => {
  const spawned: IsolateManifest[] = [];
  const kernel: PartsKernel = {
    spawn: (m) => {
      spawned.push(m);
      return { stop: () => Promise.resolve() };
    },
    publish: () => Promise.resolve(),
    watch: () => () => {},
  };
  return { kernel, spawned };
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
    await startEngine(kernel, 'isolate', noRemotes);
    await startEditor(kernel, 'isolate', surface, noRemotes);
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
    await startEngine(kernel, 'main', remotes);
    await startEditor(kernel, 'main', surface, remotes);
    expect(spawned).toEqual([]);
    expect(start).toHaveBeenCalledWith(kernel);
    expect(mount).toHaveBeenCalledWith(surface, kernel);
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
