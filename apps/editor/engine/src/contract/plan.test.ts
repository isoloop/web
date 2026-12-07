import { describe, expect, it } from 'vitest';
import { checkPlan, type QueryPlan } from './plan.ts';

describe('checkPlan', () => {
  it('accepts a finite number, a string, a boolean and null as eq', () => {
    for (const eq of [0, -1.5, 1e308, 'x', true, false, null])
      expect(checkPlan({ filter: [{ field: 'a', eq }] })).toEqual([]);
  });

  it('refuses Infinity, -Infinity and NaN, which JSON would turn into null', () => {
    for (const eq of [Infinity, -Infinity, Number.NaN])
      expect(checkPlan({ filter: [{ field: 'a.b', eq }] })).toEqual([
        "filter: a.b compares with a number JSON can't carry",
      ]);
  });

  it('refuses a non-scalar eq as before', () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a plan off the wire can hold anything
    const bad = { filter: [{ field: 'a', eq: [] }] } as unknown as QueryPlan;
    expect(checkPlan(bad)).toEqual(["filter: a compares with something that isn't a scalar"]);
  });
});
