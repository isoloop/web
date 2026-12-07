// A hand-written file with its expected results written out by hand, so the
// contract's rules can be read off one example and don't rest on the oracle.

import type { ParseError, ParseStats } from '../engine.ts';

export const SMALL_LINES = [
  // 1: a record, after a byte-order mark that isn't part of the line
  '﻿{"level":"info","service":"api","msg":"start"}',
  // 2: a record ending in \r\n
  '{"level":"error","service":"api","msg":"boom","http":{"status":500}}\r',
  // 3, 4: blank
  '',
  '   ',
  // 5: cut short
  '{"level":"error","service":"auth"',
  // 6, 7: JSON, not objects
  '[1,2]',
  'null',
  // 8: level isn't a string
  '{"level":3,"service":"api","msg":"café 🚀"}',
  // 9: no level; status is a string
  '{"service":"auth","http":{"status":"500"}}',
  // 10: no service; http is an array
  '{"level":"error","msg":"no service","http":[500]}',
];

export const SMALL_TEXT = `${SMALL_LINES.join('\n')}\n`;

/** The input lines as pages show them. */
export const SMALL_INPUT = [
  '{"level":"info","service":"api","msg":"start"}',
  '{"level":"error","service":"api","msg":"boom","http":{"status":500}}',
  '',
  '   ',
  '{"level":"error","service":"auth"',
  '[1,2]',
  'null',
  '{"level":3,"service":"api","msg":"café 🚀"}',
  '{"service":"auth","http":{"status":"500"}}',
  '{"level":"error","msg":"no service","http":[500]}',
];

export const SMALL_STATS: ParseStats = {
  records: 5,
  errors: 3,
  blank: 2,
  byLevel: { info: 1, error: 2 },
  byService: { api: 3, auth: 1 },
  fields: { level: 4, service: 4, msg: 4, http: 3 },
};

export const SMALL_ERRORS: ParseError[] = [
  { line: 5, reason: 'invalid_json' },
  { line: 6, reason: 'not_an_object' },
  { line: 7, reason: 'not_an_object' },
];

/** Each plan's output, by the plan's name in plans.ts. */
export const SMALL_OUTPUTS: Record<string, string[]> = {
  all: [SMALL_INPUT[0], SMALL_INPUT[1], SMALL_INPUT[7], SMALL_INPUT[8], SMALL_INPUT[9]].map(String),
  errors: [String(SMALL_INPUT[1]), String(SMALL_INPUT[9])],
  'api-errors': [String(SMALL_INPUT[1])],
  // Not line 9 ("500" is a string) or line 10 (an array has no `.status`).
  'status-500': [String(SMALL_INPUT[1])],
  fields: [
    '{"msg":"start"}',
    '{"msg":"boom","http.status":500}',
    '{"msg":"café 🚀"}',
    '{"http.status":"500"}',
    '{"msg":"no service"}',
  ],
  'error-fields': ['{"service":"api"}', '{}'],
  count: ['{"count":5}'],
  'count-by-service': [
    '{"service":"api","count":3}',
    '{"service":"auth","count":1}',
    '{"service":null,"count":1}',
  ],
  'count-by-level-service': [
    '{"level":"info","service":"api","count":1}',
    '{"level":"error","service":"api","count":1}',
    '{"level":3,"service":"api","count":1}',
    '{"level":null,"service":"auth","count":1}',
    '{"level":"error","service":null,"count":1}',
  ],
  'errors-by-status': ['{"http.status":500,"count":1}', '{"http.status":null,"count":1}'],
};
