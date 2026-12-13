// The shell's own vite.config.ts puts the no-Isoloop plugin on both native
// builds and their workers, and leaves it off the Isoloop build.
import type { UserConfig } from 'vite';
import { describe, expect, it } from 'vitest';
import config from '../vite.config.ts';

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
