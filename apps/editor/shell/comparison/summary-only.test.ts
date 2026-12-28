// `--summary-only` makes the summary again from a run's files: what it asks
// for on top of the figures each file was written with comes from the file's
// raw readings (`forSummary`).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const RUN = fileURLToPath(new URL('run.ts', import.meta.url));

it('makes the summary from the files’ raw readings too', () => {
  const out = mkdtempSync(join(tmpdir(), 'summary-only-'));
  try {
    const page = {
      pass: 'undisturbed',
      engine: 'chromium',
      mib: 10,
      round: 1,
      build: 'isoloop',
      stopped: false,
      // As the published run's files: the sampled peak, and no count of its samples.
      figures: { parseMs: 900, startMb: 100, peakMb: 224, hwmMb: 278 },
      raw: { memory: { startMb: 100, peakMb: 224, hwmMb: 278, samples: 5, sampleMs: 1 } },
    };
    mkdirSync(join(out, 'undisturbed'));
    writeFileSync(join(out, 'undisturbed', 'isoloop-run1.json'), JSON.stringify(page));
    const sizes = { undisturbed: [10], typing: [], scroll: [], crash: [], readers: [], files: [] };
    const args = { passes: ['undisturbed'], engines: ['chromium'], sizes, rounds: 1 };
    writeFileSync(join(out, 'run.json'), JSON.stringify({ args }));
    execFileSync(process.execPath, [RUN, '--summary-only', '--out', out], { stdio: 'pipe' });
    const text = readFileSync(join(out, 'summary.md'), 'utf8');
    expect(text).toMatch(/\| Peak memory, the kernel’s \(RSS\), MB \|.*278/);
    expect(text).toMatch(/\| Peak memory, sampled \(PSS\), MB \|.*too few/);
    expect(text).not.toContain('224');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
