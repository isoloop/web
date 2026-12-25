// The shell's own vite.config.ts puts the no-Isoloop plugin on both native
// builds and their workers, and leaves it off the Isoloop build.
import type { Inspector } from '@isoloop/host';
import type { UserConfig } from 'vite';
import { describe, expect, it } from 'vitest';
import { FEED, openFeed } from '../src/compare-feed.ts';
import config from '../vite.config.ts';
import { feedOpenings } from './builds.ts';

const resolve = (mode: string): UserConfig => {
  if (typeof config !== 'function') throw new Error('vite.config.ts exports a function');
  const out = config({ mode, command: 'build' });
  if (out instanceof Promise) throw new Error('vite.config.ts is synchronous');
  return out;
};

/** The names of `option`'s plugins, through arrays and promises. */
const names = async (option: unknown): Promise<string[]> => {
  const value: unknown = await option;
  if (Array.isArray(value)) return (await Promise.all(value.map(names))).flat();
  const name: unknown =
    typeof value === 'object' && value !== null ? Reflect.get(value, 'name') : undefined;
  return typeof name === 'string' ? [name] : [];
};

describe('the comparison’s own build', () => {
  it('goes outside dist/, which the site is assembled from', () => {
    expect(resolve('compare').build?.outDir).toBe('node_modules/.compare-dist');
    for (const mode of ['production', 'native', 'native-workers'])
      expect(resolve(mode).build?.outDir).toMatch(/^dist(\/|$)/);
  });
  it('is told apart by the name the opening sets', () => {
    const scope: Record<string, unknown> = {};
    const set = Reflect.getOwnPropertyDescriptor(globalThis, FEED);
    expect(set).toBeUndefined();
    try {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it's only stored
      openFeed(scope as unknown as Inspector);
      expect(Reflect.get(globalThis, FEED)).toBe(scope);
    } finally {
      Reflect.deleteProperty(globalThis, FEED);
    }
    const line = `Reflect.set(globalThis,\`${FEED}\`,x)`;
    expect(
      feedOpenings([
        ['dist/a.js', line],
        ['dist/b.js', 'x()'],
      ]),
    ).toEqual([`dist/a.js: ${FEED}`]);
  });
});

describe('vite.config.ts', () => {
  for (const mode of ['native', 'native-workers'])
    it(`checks the ${mode} build and its workers for Isoloop modules`, async () => {
      const built = resolve(mode);
      expect(await names(built.plugins)).toContain('editor-no-isoloop');
      expect(await names(built.worker?.plugins?.())).toContain('editor-no-isoloop');
    });

  it('leaves the check off the Isoloop build', async () => {
    const built = resolve('production');
    expect(await names(built.plugins)).not.toContain('editor-no-isoloop');
    expect(await names(built.worker?.plugins?.())).not.toContain('editor-no-isoloop');
  });
});
