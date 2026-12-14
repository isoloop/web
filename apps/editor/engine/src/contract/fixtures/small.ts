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
  // 11: service is an object; a float with a trailing zero, an integer past
  // 2^53, and 500 as an exponent
  '{"level":"info","service":{"name":"api"},"load":1.50,"seq":9007199254740993,"http":{"status":5e2}}',
  // 12: the same numbers written another way
  '{"level":"warn","service":"api","load":1.5,"http":{"status":500.0}}',
  // 13: a float that is a whole number, and an escape kept as written
  '{"level":"warn","load":1.0,"msg":"caf\\u00e9"}',
  // 14: spaces around everything, an escaped key, an upper-case exponent
  '{ "level" : "debug" , "lo\\u0061d" : 2.5E3 }',
  // 15: valid by the JSON grammar: a lone-surrogate escape, and a number past
  // a double's range (Infinity)
  '{"level":"info","service":"\\ud800 lone","load":1e400}',
  // 16: a duplicate key (the last wins), an explicit null, -Infinity
  '{"level":"warn","level":"error","service":null,"load":-1e400}',
  // 17, 18: out-of-range numbers written another way: they group with 1e400
  // and -1e400, as Infinity and -Infinity
  '{"level":"debug","load":1e999}',
  '{"level":"debug","load":-1e999}',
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
  '{"level":"info","service":{"name":"api"},"load":1.50,"seq":9007199254740993,"http":{"status":5e2}}',
  '{"level":"warn","service":"api","load":1.5,"http":{"status":500.0}}',
  '{"level":"warn","load":1.0,"msg":"caf\\u00e9"}',
  '{ "level" : "debug" , "lo\\u0061d" : 2.5E3 }',
  '{"level":"info","service":"\\ud800 lone","load":1e400}',
  '{"level":"warn","level":"error","service":null,"load":-1e400}',
  '{"level":"debug","load":1e999}',
  '{"level":"debug","load":-1e999}',
];

export const SMALL_STATS: ParseStats = {
  records: 13,
  errors: 3,
  blank: 2,
  byLevel: { info: 3, error: 3, warn: 2, debug: 3 },
  byService: { api: 4, auth: 1, '\ud800 lone': 1 },
  fields: { level: 12, service: 8, msg: 5, http: 5, load: 8, seq: 1 },
  other: { byLevel: 0, byService: 0, fields: 0 },
};

export const SMALL_ERRORS: ParseError[] = [
  { line: 5, reason: 'invalid_json' },
  { line: 6, reason: 'not_an_object' },
  { line: 7, reason: 'not_an_object' },
];

const input = (line: number): string => String(SMALL_INPUT[line - 1]);

/** Each plan's output, by the plan's name in plans.ts. */
export const SMALL_OUTPUTS: Record<string, string[]> = {
  all: [1, 2, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map(input),
  errors: [input(2), input(10), input(16)],
  'api-errors': [input(2)],
  // 500, 5e2 and 500.0 are one number. Not line 9 ("500" is a string) or
  // line 10 (an array has no `.status`).
  'status-500': [input(2), input(11), input(12)],
  fields: [
    '{"msg":"start"}',
    '{"msg":"boom","http.status":500}',
    '{"msg":"café 🚀"}',
    '{"http.status":"500"}',
    '{"msg":"no service"}',
    '{"http.status":5e2}',
    '{"http.status":500.0}',
    '{"msg":"caf\\u00e9"}',
    '{}',
    '{}',
    '{}',
    '{}',
    '{}',
  ],
  'error-fields': ['{"service":"api"}', '{}', '{"service":null}'],
  count: ['{"count":13}'],
  // Groups in the order their first record comes; a missing service, an
  // object and an explicit null all group as null.
  'count-by-service': [
    '{"service":"api","count":4}',
    '{"service":"auth","count":1}',
    '{"service":null,"count":7}',
    '{"service":"\\ud800 lone","count":1}',
  ],
  'count-by-level-service': [
    '{"level":"info","service":"api","count":1}',
    '{"level":"error","service":"api","count":1}',
    '{"level":3,"service":"api","count":1}',
    '{"level":null,"service":"auth","count":1}',
    '{"level":"error","service":null,"count":2}',
    '{"level":"info","service":null,"count":1}',
    '{"level":"warn","service":"api","count":1}',
    '{"level":"warn","service":null,"count":1}',
    '{"level":"debug","service":null,"count":3}',
    '{"level":"info","service":"\\ud800 lone","count":1}',
  ],
  'errors-by-status': ['{"http.status":500,"count":1}', '{"http.status":null,"count":2}'],
  metrics: [
    '{}',
    '{"http.status":500}',
    '{}',
    '{"http.status":"500"}',
    '{}',
    '{"load":1.50,"seq":9007199254740993,"http.status":5e2}',
    '{"load":1.5,"http.status":500.0}',
    '{"load":1.0}',
    '{"load":2.5E3}',
    '{"load":1e400}',
    '{"load":-1e400}',
    '{"load":1e999}',
    '{"load":-1e999}',
  ],
  // 1.50 and 1.5 are one group, written as its first record has it. So are
  // 1e400 and 1e999 (Infinity), and -1e400 and -1e999 (-Infinity).
  'count-by-load': [
    '{"load":null,"count":5}',
    '{"load":1.50,"count":2}',
    '{"load":1.0,"count":1}',
    '{"load":2.5E3,"count":1}',
    '{"load":1e400,"count":2}',
    '{"load":-1e400,"count":2}',
  ],
  'null-service': [input(16)],
};
