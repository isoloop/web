// Writes expected.json from the oracle: `pnpm fixtures:expected`. Run it only
// after a deliberate change to the generator, the plans or the contract, and
// say why in the PR: every engine is held to this file.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Expected } from './expected.ts';
import { FIXTURES, generate, sha256 } from './generate.ts';
import { output, parseAll } from './oracle.ts';
import { PLANS } from './plans.ts';

const expected: Expected = {};
// One fixture and one plan at a time: the order is the file's order.
/* oxlint-disable eslint/no-await-in-loop */
for (const fixture of FIXTURES) {
  const bytes = generate(fixture);
  const parsed = parseAll(bytes);
  const outputs: Expected[string]['outputs'] = {};
  for (const [name, plan] of Object.entries(PLANS)) {
    const lines = output(parsed, plan);
    outputs[name] = {
      total: lines.length,
      sha256: await sha256(lines.join('\n')),
      head: lines.slice(0, 3),
    };
  }
  expected[fixture.name] = {
    sha256: await sha256(bytes),
    bytes: bytes.length,
    lines: parsed.lines.length,
    inputSha256: await sha256(parsed.lines.join('\n')),
    stats: parsed.stats,
    errors: parsed.errors,
    outputs,
  };
}
/* oxlint-enable eslint/no-await-in-loop */
writeFileSync(join(import.meta.dirname, 'expected.json'), `${JSON.stringify(expected, null, 2)}\n`);
