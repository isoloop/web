import { describe, expect, it } from 'vitest';
import { isJsonObject } from './plan.ts';
import { keysInOrder, sourceAt } from './source.ts';

describe('sourceAt', () => {
  it('gives numbers as written', () => {
    const line = '{"a":1.50,"b":5e2,"c":-0.0,"d":9007199254740993}';
    expect(['a', 'b', 'c', 'd'].map((path) => sourceAt(line, path))).toEqual([
      '1.50',
      '5e2',
      '-0.0',
      '9007199254740993',
    ]);
  });

  it('follows dotted paths through objects, not arrays', () => {
    const line = '{"http":{"status":500.0,"h":{"x":"}]"}},"list":[{"a":1}]}';
    expect(sourceAt(line, 'http.status')).toBe('500.0');
    expect(sourceAt(line, 'http.h')).toBe('{"x":"}]"}');
    expect(sourceAt(line, 'http.h.x')).toBe('"}]"');
    expect(sourceAt(line, 'list.a')).toBeUndefined();
    expect(sourceAt(line, 'http.missing')).toBeUndefined();
  });

  it('keeps strings and escapes as written, and reads escaped keys', () => {
    const line = '{ "m" : "a \\"quoted\\" caf\\u00e9" , "k\\u0065y" : true }';
    expect(sourceAt(line, 'm')).toBe('"a \\"quoted\\" caf\\u00e9"');
    expect(sourceAt(line, 'key')).toBe('true');
  });

  it('takes the last of duplicate keys, as JSON.parse does', () => {
    expect(sourceAt('{"a":1,"a":2.0}', 'a')).toBe('2.0');
  });
});

describe('keysInOrder', () => {
  it('gives top-level keys as written, integer-like ones included, each once', () => {
    const line = ' { "b" : {"x":1} , "7":[1,{"y":2}], "lo\\u0061d":"}", "b":2, "load":3 }';
    const parsed: unknown = JSON.parse(line);
    expect(isJsonObject(parsed) && Object.keys(parsed)).toEqual(['7', 'b', 'load']);
    expect(keysInOrder(line)).toEqual(['b', '7', 'load']);
  });

  it('gives none for an empty object', () => {
    expect(keysInOrder('{}')).toEqual([]);
  });
});
