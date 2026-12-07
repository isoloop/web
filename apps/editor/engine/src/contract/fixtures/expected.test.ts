// expected.json is what the oracle gives today: a change to the oracle, the
// generator or the plans that isn't written out with `pnpm fixtures:expected`
// fails here, not in every engine's suite.

import { describe, expect, it } from 'vitest';
import type { Expected } from './expected.ts';
import expectedJson from './expected.json';
import { FIXTURES, generate, sha256 } from './generate.ts';
import { output, parseAll } from './oracle.ts';
import { PLANS } from './plans.ts';
import { SMALL_ERRORS, SMALL_INPUT, SMALL_OUTPUTS, SMALL_STATS, SMALL_TEXT } from './small.ts';

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- our own file, written by write-expected.ts
const expected = expectedJson as Expected;

describe('the oracle', () => {
  it('gives the hand-written results for the small file', () => {
    const parsed = parseAll(new TextEncoder().encode(SMALL_TEXT));
    expect(parsed.lines).toEqual(SMALL_INPUT);
    expect(parsed.stats).toEqual(SMALL_STATS);
    expect(parsed.errors).toEqual(SMALL_ERRORS);
    for (const [name, lines] of Object.entries(SMALL_OUTPUTS)) {
      expect(output(parsed, PLANS[name] ?? {}), name).toEqual(lines);
    }
  });

  it.each(FIXTURES.map((fixture) => [fixture.name, fixture] as const))(
    'matches expected.json for %s',
    async (name, fixture) => {
      const bytes = generate(fixture);
      const parsed = parseAll(bytes);
      const want = expected[name];
      expect(await sha256(bytes)).toBe(want?.sha256);
      expect(parsed.stats).toEqual(want?.stats);
      expect(parsed.errors).toEqual(want?.errors);
      for (const [planName, plan] of Object.entries(PLANS)) {
        const lines = output(parsed, plan);
        // oxlint-disable-next-line eslint/no-await-in-loop -- one plan at a time
        expect(await sha256(lines.join('\n')), planName).toBe(want?.outputs[planName]?.sha256);
      }
    },
  );
});
