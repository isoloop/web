import { describe, expect, it } from 'vitest';
import { checkPlan, type QueryPlan } from '../../../engine/src/contract/plan.ts';
import { compileQuery, type QueryError } from './index.ts';

function plan(text: string): QueryPlan {
  const result = compileQuery(text);
  if (!result.ok) throw new Error(`"${text}" failed: ${result.error.message}`);
  expect(checkPlan(result.plan)).toEqual([]);
  return result.plan;
}

function error(text: string): QueryError {
  const result = compileQuery(text);
  if (result.ok) throw new Error(`"${text}" compiled to ${JSON.stringify(result.plan)}`);
  return result.error;
}

/** The underlined text of an error. */
const marked = (text: string): string => {
  const { start, end } = error(text);
  return text.slice(start, end);
};

describe('filters', () => {
  it('compiles one filter', () => {
    expect(plan('level=error')).toEqual({ filter: [{ field: 'level', eq: 'error' }] });
  });

  it('compiles several filters, all of which must match', () => {
    expect(plan('level=error   service=api\tcode=500')).toEqual({
      filter: [
        { field: 'level', eq: 'error' },
        { field: 'service', eq: 'api' },
        { field: 'code', eq: 500 },
      ],
    });
  });

  it('keeps dotted paths and repeated fields', () => {
    expect(plan('http.status=500 http.status=501').filter).toEqual([
      { field: 'http.status', eq: 500 },
      { field: 'http.status', eq: 501 },
    ]);
  });

  it('turns an empty or blank query into the plan that outputs every line', () => {
    expect(plan('')).toEqual({});
    expect(plan('  \n ')).toEqual({});
  });

  it('keeps = inside a bare value, and = and , inside a quoted one', () => {
    expect(plan('url=a=b').filter).toEqual([{ field: 'url', eq: 'a=b' }]);
    expect(plan('url="a=b,c"').filter).toEqual([{ field: 'url', eq: 'a=b,c' }]);
    expect(plan('level="\'error\'"').filter).toEqual([{ field: 'level', eq: "'error'" }]);
  });
});

describe('stages', () => {
  it('compiles count by to groupBy and a count aggregate', () => {
    expect(plan('| count by service, level')).toEqual({
      groupBy: ['service', 'level'],
      aggregate: { count: { fn: 'count' } },
    });
    expect(plan('|count by a,b.c ,d').groupBy).toEqual(['a', 'b.c', 'd']);
  });

  it('compiles a bare count to a count with no groupBy', () => {
    expect(plan('| count')).toEqual({ aggregate: { count: { fn: 'count' } } });
    expect(plan('level=error | count')).toEqual({
      filter: [{ field: 'level', eq: 'error' }],
      aggregate: { count: { fn: 'count' } },
    });
  });

  it('compiles fields to map', () => {
    expect(plan('| fields ts, msg')).toEqual({ map: ['ts', 'msg'] });
    expect(plan('level=error | fields ts,http.status')).toEqual({
      filter: [{ field: 'level', eq: 'error' }],
      map: ['ts', 'http.status'],
    });
  });

  it('compiles a filter, count by and spacing together', () => {
    expect(plan('  level=error  http.status=500 |  count   by  service  ')).toEqual({
      filter: [
        { field: 'level', eq: 'error' },
        { field: 'http.status', eq: 500 },
      ],
      groupBy: ['service'],
      aggregate: { count: { fn: 'count' } },
    });
  });

  it('allows a stage alone, with no filters', () => {
    expect(plan('| fields a')).toEqual({ map: ['a'] });
  });
});

const eq = (text: string): unknown => plan(`x=${text}`).filter?.[0]?.eq;

describe('literal typing (decision 40)', () => {
  it('reads a bare number as a number', () => {
    expect(eq('500')).toBe(500);
    expect(eq('5e2')).toBe(500);
    expect(eq('500.0')).toBe(500);
    expect(eq('-1.5')).toBe(-1.5);
    expect(eq('0')).toBe(0);
    expect(eq('1E+3')).toBe(1000);
    expect(eq('9007199254740993')).toBe(9007199254740992);
  });

  it('reads true, false and null as themselves', () => {
    expect(eq('true')).toBe(true);
    expect(eq('false')).toBe(false);
    expect(eq('null')).toBe(null);
  });

  it('reads a double-quoted literal as a string, with JSON escapes', () => {
    expect(eq('"500"')).toBe('500');
    expect(eq('"true"')).toBe('true');
    expect(eq('"null"')).toBe('null');
    expect(eq('"a b|c"')).toBe('a b|c');
    expect(eq('"a\\"b\\n\\u00e9"')).toBe('a"b\né');
    expect(eq('""')).toBe('');
  });

  it('reads any other bare word as a string', () => {
    for (const word of [
      'error',
      'True',
      'NULL',
      '+5',
      '.5',
      '5.',
      '007',
      '0x10',
      'NaN',
      'Infinity',
      '1e',
      '5e2x',
      '-',
    ])
      expect(eq(word)).toBe(word);
  });

  it('refuses a number a plan on the bus could not carry', () => {
    expect(marked('x=1e400')).toBe('1e400');
  });

  it('refuses a bare value that starts with a single quote, suggesting the quoted form', () => {
    expect(error("level='error'")).toMatchObject({
      start: 6,
      end: 13,
      message: `quote it: "'error'"`,
    });
    expect(marked("a=1 level='x'")).toBe("'x'");
    expect(error("a='")).toMatchObject({ start: 2, end: 3, message: `quote it: "'"` });
  });

  it('refuses a bare value that holds a comma, suggesting the quoted form', () => {
    expect(error('a=1,b=2')).toMatchObject({ start: 2, end: 7, message: 'quote it: "1,b=2"' });
    expect(marked('x=1 url=a,b | count')).toBe('a,b');
    expect(error('a=,')).toMatchObject({ start: 2, end: 3, message: 'quote it: ","' });
  });

  it('leaves commas in field lists alone', () => {
    expect(plan('| count by a, b').groupBy).toEqual(['a', 'b']);
    expect(plan('| fields a,b').map).toEqual(['a', 'b']);
  });

  it('lets a quoted value be followed by another filter or a stage', () => {
    expect(plan('a="x" b="y"| count').filter).toHaveLength(2);
  });
});

describe('error positions', () => {
  it('underlines a word that is not a filter', () => {
    expect(error('level=error oops')).toMatchObject({ start: 12, end: 16 });
    expect(marked('level=error oops')).toBe('oops');
  });

  it('points at a missing value', () => {
    expect(error('a=')).toMatchObject({ start: 2, end: 2 });
    expect(marked('a= b=1')).toBe(' ');
  });

  it('points at a missing field name', () => {
    expect(marked('=5')).toBe('=');
    expect(marked('a=1 "x"=2')).toBe('"');
  });

  it('underlines a path that is not a path', () => {
    expect(marked('a..b=1')).toBe('a..b');
    expect(marked('.a=1')).toBe('.a');
    expect(marked('x=1 | fields a, b.')).toBe('b.');
    expect(marked('| count by a.')).toBe('a.');
  });

  it('underlines an unterminated string to the end', () => {
    expect(error('a="b')).toMatchObject({ start: 2, end: 4 });
  });

  it('underlines a string with a bad escape', () => {
    expect(marked('a="x\\q" b=1')).toBe('"x\\q"');
  });

  it('refuses text glued to a string and a quote inside a bare value', () => {
    expect(marked('a="x"y')).toBe('y');
    expect(marked('a=x"y"')).toBe('"');
  });

  it('underlines the whole of a character that is more than one UTF-16 unit', () => {
    // An emoji, one with a skin tone, a flag and a joined family.
    for (const character of ['😀', '👍🏽', '🇷🇴', '👩‍👩‍👧']) {
      expect(marked(`a="x"${character}`)).toBe(character);
      expect(marked(`a="x"${character}z b=1`)).toBe(character);
    }
  });

  it('still shows its errors where the browser has no Intl.Segmenter', () => {
    const { Segmenter } = Intl;
    Reflect.deleteProperty(Intl, 'Segmenter');
    try {
      expect(error('a=')).toMatchObject({ start: 2, end: 2 });
      expect(error('| fields a,')).toMatchObject({ start: 11, end: 11 });
      expect(marked('a= b=1')).toBe(' ');
      // A whole code point, never half of a surrogate pair.
      expect(marked('a="x"😀')).toBe('😀');
      expect(marked('a="x"👍🏽')).toBe('👍');
    } finally {
      Object.assign(Intl, { Segmenter });
    }
  });

  it('refuses an empty count by (decision 51)', () => {
    expect(error('| count by')).toMatchObject({ start: 10, end: 10 });
    expect(error('| count by |')).toMatchObject({ message: 'expected a field name' });
    expect(error('| count by a,')).toMatchObject({ start: 13, end: 13 });
  });

  it('refuses an empty fields', () => {
    expect(error('| fields')).toMatchObject({ start: 8, end: 8 });
  });

  it('underlines a stray word, an unknown stage and a bare pipe', () => {
    expect(marked('| fields a b')).toBe('b');
    expect(marked('| sort a')).toBe('sort');
    expect(marked('a=1 |')).toBe('|');
    expect(marked('a=1 | | count')).toBe('|');
    expect(marked('| count a')).toBe('a');
    expect(marked('| count x=1')).toBe('x');
  });

  it('underlines a second stage, and a repeated fields', () => {
    expect(marked('| count | fields a')).toBe('| fields a');
    expect(marked('| fields a | fields b')).toBe('| fields b');
  });

  it('refuses a field named twice, and count as a group', () => {
    expect(marked('| fields a, b, a')).toBe('a');
    expect(error('| fields a, b, a').start).toBe(15);
    expect(marked('| count by a, a')).toBe('a');
    expect(marked('| count by count')).toBe('count');
  });

  it('counts offsets in UTF-16 units', () => {
    expect(error('é=1 oops')).toMatchObject({ start: 4, end: 8 });
    expect(marked('a="é" oops')).toBe('oops');
  });

  it('gives every error a non-empty message and a span inside the text', () => {
    for (const text of [
      'a',
      'a=',
      '=',
      '"',
      'a="',
      '|',
      '| count by',
      '| x',
      'a=1 | count by a,,b',
      'a=1e999',
    ]) {
      const e = error(text);
      expect(e.message.length).toBeGreaterThan(0);
      expect(e.start).toBeGreaterThanOrEqual(0);
      expect(e.end).toBeGreaterThanOrEqual(e.start);
      expect(e.end).toBeLessThanOrEqual(text.length);
    }
  });
});

describe('safety', () => {
  it('treats code-looking text as plain strings', () => {
    expect(plan('x=constructor y=__proto__').filter).toEqual([
      { field: 'x', eq: 'constructor' },
      { field: 'y', eq: '__proto__' },
    ]);
    expect(plan('__proto__=1').filter).toEqual([{ field: '__proto__', eq: 1 }]);
  });
});
