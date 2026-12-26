import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { Build, Measured } from './passes.ts';
import { runSet, type Recorded } from './rounds.ts';

const SET = { pass: 'crash', engine: 'chromium', mib: 1, round: 1, file: 'f' } as const;
const stop: Measured = { stopped: true, stage: 'parse', error: 'it stopped', errors: [] };
const fault: Measured = { stopped: false, failed: true, stage: 'launch', error: 'no', errors: [] };

/** Runs a set whose pages come out as `pages` says, by build and try, and gives where each run is in the end. */
async function ran(pages: (build: Build, attempt: number) => Measured, retries = 2) {
  const kept = new Map<string, Recorded>();
  const tries = new Map<Build, number>();
  await runSet(
    SET,
    retries,
    ({ build }) => {
      const attempt = (tries.get(build) ?? 0) + 1;
      tries.set(build, attempt);
      return Promise.resolve(pages(build, attempt));
    },
    {
      write: (path, run) => kept.set(path, run),
      move: (from, to) => {
        const run = kept.get(from);
        if (!run) throw new Error(`nothing at ${from}`);
        kept.delete(from);
        kept.set(to, run);
      },
    },
  );
  return [...kept.keys()];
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
  it('writes each page as it ends, before the round’s next one', async () => {
    const wrote: string[] = [];
    let pages = 0;
    const cut = runSet(
      SET,
      0,
      () => {
        pages += 1;
        // The second page never comes back: the run is cut short there.
        return pages === 1 ? Promise.resolve(stop) : new Promise<Measured>(() => {});
      },
      { write: (path) => wrote.push(path), move: () => {} },
    );
    await vi.waitFor(() => expect(pages).toBe(2));
    expect(wrote).toEqual(['unfinished/try1/crash/chromium/1mib/native-workers-run1.json']);
    void cut;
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
      const sizes = { crash: [1], typing: [], scroll: [], undisturbed: [], readers: [], files: [] };
      const args = { rounds: 2, passes: ['crash'], engines: ['chromium', 'firefox'], sizes };
      write('run.json', { args });
      // Cut off halfway, as a full disk leaves it.
      mkdirSync(join(out, at), { recursive: true });
      writeFileSync(join(out, at, 'isoloop-run3.json'), '{"pass": "cra');
      // The second round was cut short after its first page, which had stopped.
      write(`unfinished/try1/${at}/isoloop-run2.json`, {
        ...base,
        build: 'isoloop',
        round: 2,
        stopped: true,
        stage: 'parse',
        error: 'it hung',
      });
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
      expect(done.stderr).toBe(`skipped, can’t be read:\n- \`${at}/isoloop-run3.json\`\n`);
      const text = readFileSync(join(out, 'summary.md'), 'utf8');
      expect(text).toMatch(/Native \+ worker, round 1.*page stopped during parse \(it stopped\)/);
      expect(text).toContain('1 engine restarts, not 0');
      expect(text).toContain(
        `can’t be read\n\nNo figure has them.\n\n- \`${at}/isoloop-run3.json\``,
      );
      expect(text).toMatch(/Isoloop, round 2.*\(it hung\); its round never finished/);
      expect(text).toContain('### firefox, 1 MiB, 0 of 2 rounds\n\nNo page was measured.');
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
