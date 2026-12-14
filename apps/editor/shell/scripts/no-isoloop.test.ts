import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { isoloopModules, noIsoloop } from './no-isoloop.ts';

const root = fileURLToPath(new URL('fixtures/with-isoloop/', import.meta.url));

/** Builds `entry` from the fixture, in memory, as the native builds are configured. */
const buildEntry = async (entry: string) =>
  build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [noIsoloop()],
    worker: { format: 'es', plugins: () => [noIsoloop()] },
    build: { write: false, minify: true, rolldownOptions: { input: `${root}${entry}` } },
  });

describe('noIsoloop', () => {
  it('finds @isoloop modules as npm and pnpm lay them out', () => {
    expect(
      isoloopModules([
        '/app/node_modules/@isoloop/bus/dist/index.js',
        '/app/node_modules/.pnpm/@isoloop+federation@0.3.0/node_modules/@isoloop/federation/dist/index.js',
        'C:\\app\\node_modules\\@isoloop\\host\\dist\\index.js',
        '/app/node_modules/@module-federation/runtime/dist/index.js',
        '/app/src/isoloop.ts',
      ]),
    ).toEqual([
      '/app/node_modules/@isoloop/bus/dist/index.js',
      '/app/node_modules/.pnpm/@isoloop+federation@0.3.0/node_modules/@isoloop/federation/dist/index.js',
      'C:\\app\\node_modules\\@isoloop\\host\\dist\\index.js',
    ]);
  });

  it('fails a build whose entry imports an @isoloop package', async () => {
    await expect(buildEntry('main.ts')).rejects.toThrow(/@isoloop[\\/+]federation/);
  });

  it('fails a build whose worker imports an @isoloop package', async () => {
    await expect(buildEntry('main-worker.ts')).rejects.toThrow(/@isoloop[\\/+]bus/);
  });

  it('fails a build whose entry imports editor-contracts, not editor-contracts/values', async () => {
    await expect(buildEntry('contracts.ts')).rejects.toThrow(/@isoloop[\\/+]bus/);
  });

  it('passes a build with no @isoloop module', async () => {
    await expect(buildEntry('clean.ts')).resolves.toBeDefined();
  });
});
