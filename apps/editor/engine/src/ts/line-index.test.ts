import { describe, expect, it } from 'vitest';
import { LineIndex } from './line-index.ts';

describe('LineIndex', () => {
  it('gives each line its byte range, the \\n included', () => {
    const index = new LineIndex();
    index.push(8); // '{"a":1}\n'
    index.push(9); // '\n'
    index.push(17); // '{"a":2}', no \n after it
    expect(index.length).toBe(3);
    expect([0, 1, 2].map((line) => [index.start(line), index.end(line)])).toEqual([
      [0, 8],
      [8, 9],
      [9, 17],
    ]);
  });

  it('grows past its first capacity and keeps offsets past 2^32', () => {
    const index = new LineIndex(2);
    const big = 2 ** 32 + 5;
    for (let line = 1; line <= 1000; line += 1) index.push(line * 10);
    index.push(big);
    expect(index.length).toBe(1001);
    expect(index.start(500)).toBe(5000);
    expect(index.end(1000)).toBe(big);
  });

  it("refuses a line it doesn't have, and an offset that goes back", () => {
    const index = new LineIndex();
    index.push(4);
    expect(() => index.end(1)).toThrow(RangeError);
    expect(() => index.start(-1)).toThrow(RangeError);
    expect(() => index.push(3)).toThrow(RangeError);
  });

  it('starts again on clear', () => {
    const index = new LineIndex();
    index.push(4);
    index.clear();
    expect(index.length).toBe(0);
    index.push(2);
    expect(index.end(0)).toBe(2);
  });
});
