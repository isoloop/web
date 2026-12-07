// Loads a remote's `./X` entry on the main thread (decision 7), with Module
// Federation's own runtime: `@isoloop/federation` loads remotes into isolates
// only. The shell shares its Preact as the loader entry does in a worker, and
// with the same strategy, so the editor remote takes the shell's copy.
import { createInstance } from '@module-federation/runtime';
import { PREACT_SHARED } from './preact.ts';
import type { RemoteName } from './remotes.ts';

export type MainThreadRemotes = {
  load<T>(remote: RemoteName, expose: string): Promise<T>;
};

export function mainThreadRemotes(
  entries: Readonly<Record<RemoteName, string>>,
): MainThreadRemotes {
  const shared = Object.fromEntries(
    Object.entries(PREACT_SHARED).map(([pkg, p]) => [
      pkg,
      {
        version: p.version,
        get: async () => {
          const mod = await p.import();
          return () => mod;
        },
        shareConfig: { singleton: true, requiredVersion: false as const },
      },
    ]),
  );
  const mf = createInstance({
    name: 'shell',
    remotes: Object.entries(entries).map(([name, entry]) => ({ name, entry, type: 'module' })),
    shared,
    shareStrategy: 'loaded-first',
  });
  return {
    async load<T>(remote: RemoteName, expose: string): Promise<T> {
      const mod = await mf.loadRemote<T>(`${remote}/${expose}`);
      if (mod === null) throw new Error(`remote "${remote}" gave nothing for ./${expose}`);
      return mod;
    },
  };
}
