// One round of a pass: its builds in turn, and again when one of them is left out.
import { join } from 'node:path';
import { rotated } from './args.ts';
import { figuresOf, rejections } from './figures.ts';
import { BUILDS_OF, type EngineName, type Measured, type Pass, type Run } from './passes.ts';
import type { Result } from './summary.ts';

export type Recorded = Result & {
  rejected?: string[];
  attempt: number;
  order: number;
  raw: Measured;
};

/** What run `r` is called on disk. */
const pathOf = (r: Pick<Result, 'pass' | 'engine' | 'build' | 'mib' | 'round'>): string =>
  join(r.pass, r.engine, `${r.mib}mib`, `${r.build.replace(':', '-')}-run${r.round}.json`);

/** Where the runs go, by their paths in the results folder. */
export interface Store {
  write(path: string, run: Recorded): void;
  move(from: string, to: string): void;
}

/**
 * Runs one round's builds for a pass, a browser and a size, again when one of
 * them is left out. Each run is written as its page ends, under `unfinished/`,
 * and moved once its round is done, so a run cut short loses none.
 */
export async function runSet(
  set: { pass: Pass; engine: EngineName; mib: number; round: number; file: string },
  retries: number,
  measured: (run: Run) => Promise<Measured>,
  store: Store,
): Promise<void> {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const runs: Recorded[] = [];
    for (const [order, build] of rotated(BUILDS_OF[set.pass], set.round).entries()) {
      // oxlint-disable-next-line no-await-in-loop -- one page at a time
      const raw = await measured({ ...set, build });
      const why = rejections(set.pass, raw);
      const { file: _file, ...rest } = set;
      const run: Recorded = {
        ...rest,
        build,
        order: order + 1,
        attempt: attempt + 1,
        stopped: raw.stopped,
        ...(raw.stage === undefined ? {} : { stage: raw.stage }),
        ...(raw.error === undefined ? {} : { error: raw.error }),
        figures: figuresOf(set.pass, raw),
        ...(why.length > 0 ? { rejected: why } : {}),
        raw,
      };
      store.write(join('unfinished', `try${attempt + 1}`, pathOf(run)), run);
      runs.push(run);
    }
    const left = runs.some((r) => r.rejected);
    // A set with a run left out goes as a whole, so a round's builds always ran together.
    const to = left ? join('rejected', `try${attempt + 1}`) : '';
    for (const r of runs)
      store.move(join('unfinished', `try${attempt + 1}`, pathOf(r)), join(to, pathOf(r)));
    if (!left) return;
  }
}
