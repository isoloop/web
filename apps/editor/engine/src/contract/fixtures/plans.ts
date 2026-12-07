// The plans the suite runs on every fixture, by name. Between them they cover
// each stage alone and together, a nested path, a number compared with a
// number, a missing group value, and aggregate with no groupBy, numbers
// written as floats and exponents, and an object where a group value goes.

import type { QueryPlan } from '../plan.ts';

const count = { count: { fn: 'count' } } as const;

export const PLANS: Readonly<Record<string, QueryPlan>> = {
  all: {},
  errors: { filter: [{ field: 'level', eq: 'error' }] },
  'api-errors': {
    filter: [
      { field: 'level', eq: 'error' },
      { field: 'service', eq: 'api' },
    ],
  },
  'status-500': { filter: [{ field: 'http.status', eq: 500 }] },
  fields: { map: ['ts', 'msg', 'http.status'] },
  'error-fields': { filter: [{ field: 'level', eq: 'error' }], map: ['ts', 'service', 'user.id'] },
  count: { aggregate: count },
  'count-by-service': { groupBy: ['service'], aggregate: count },
  'count-by-level-service': { groupBy: ['level', 'service'], aggregate: count },
  'errors-by-status': {
    filter: [{ field: 'level', eq: 'error' }],
    groupBy: ['http.status'],
    aggregate: count,
  },
  // Numbers as written: floats, exponents and integers past 2^53.
  metrics: { map: ['load', 'seq', 'http.status'] },
  'count-by-load': { groupBy: ['load'], aggregate: count },
  // A number out of a double's range compares as Infinity.
  'load-infinite': { filter: [{ field: 'load', eq: Infinity }] },
  // Only an explicit null, not a missing service.
  'null-service': { filter: [{ field: 'service', eq: null }] },
};
