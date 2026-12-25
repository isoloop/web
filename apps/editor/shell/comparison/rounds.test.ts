import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Build, Measured } from './passes.ts';
import { runSet, type Recorded } from './rounds.ts';

const SET = { pass: 'crash', engine: 'chromium', mib: 1, round: 1, file: 'f' } as const;
const stop: Measured = { stopped: true, stage: 'parse', error: 'it stopped', errors: [] };
const fault: Measured = { stopped: false, failed: true, stage: 'launch', error: 'no', errors: [] };

/** Runs a set whose pages come out as `pages` says, by build and try, and gives what was kept. */
async function ran(pages: (build: Build, attempt: number) => Measured, retries = 2) {
  const kept: [string, Recorded][] = [];
  const tries = new Map<Build, number>();
  await runSet(
    SET,
    retries,
    ({ build }) => {
      const attempt = (tries.get(build) ?? 0) + 1;
      tries.set(build, attempt);
      return Promise.resolve(pages(build, attempt));
    },
    (path, run) => kept.push([path, run]),
  );
  return kept.map(([path]) => path);
}

describe('runSet', () => {
  it('runs a round once when none of its pages is left out, a stop included', async () => {
    expect(await ran(() => stop)).toEqual([
      'crash/chromium/1mib/native-workers-run1.json',
      'crash/chromium/1mib/isoloop-run1.json',
    ]);
  });
  it('runs every build again when one is left out', async () => {
    const kept = await ran((b, n) => (b === 'isoloop' && n === 1 ? fault : stop));
    expect(kept).toEqual([
      'rejected/try1/crash/chromium/1mib/native-workers-run1.json',
      'rejected/try1/crash/chromium/1mib/isoloop-run1.json',
      'crash/chromium/1mib/native-workers-run1.json',
      'crash/chromium/1mib/isoloop-run1.json',
    ]);
  });
  it('gives up after the last try', async () => {
    expect(await ran(() => fault, 1)).toHaveLength(4);
  });
});

describe('the summary a run writes', () => {
  it('lists a page that stopped, though its round ran again for another build’s sake', () => {
    const out = mkdtempSync(join(tmpdir(), 'rounds-'));
    try {
      const write = (path: string, value: unknown): void => {
        mkdirSync(dirname(join(out, path)), { recursive: true });
        writeFileSync(join(out, path), JSON.stringify(value));
      };
      const base = { ...SET, attempt: 1, stopped: false, figures: {}, raw: {} };
      const at = 'crash/chromium/1mib';
      write('run.json', { args: { rounds: 1 } });
      write(`rejected/try1/${at}/native-workers-run1.json`, {
        ...base,
        build: 'native-workers',
        stopped: true,
        stage: 'parse',
        error: 'it stopped',
      });
      write(`rejected/try1/${at}/isoloop-run1.json`, {
        ...base,
        build: 'isoloop',
        rejected: ['1 engine restarts, not 0'],
      });
      for (const build of ['native-workers', 'isoloop'])
        write(`${at}/${build}-run1.json`, { ...base, build, attempt: 2, figures: { parseMs: 5 } });
      const run = fileURLToPath(new URL('./run.ts', import.meta.url));
      const done = spawnSync('node', [run, '--summary-only', '--out', out], { encoding: 'utf8' });
      expect(done.stderr).toBe('');
      const text = readFileSync(join(out, 'summary.md'), 'utf8');
      expect(text).toMatch(/Native \+ worker, round 1.*page stopped during parse \(it stopped\)/);
      expect(text).toContain('1 engine restarts, not 0');
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
