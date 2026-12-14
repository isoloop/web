import type { Stats } from 'editor-contracts';
import { describe, expect, it } from 'vitest';
import { NONE_SHOWN, nextShown, type Shown } from './shown.ts';
import { SUMMARY_TEXT } from './Summary.tsx';

const stats = (records: number): Stats => ({
  records,
  errors: 0,
  blank: 0,
  byLevel: {},
  byService: {},
  fields: {},
  other: { byLevel: 0, byService: 0, fields: 0 },
});

/** Each render's stats value and file id, in order. */
const run = (renders: [Stats | undefined, string | undefined][], from: Shown = NONE_SHOWN) =>
  renders.reduce((s, [value, file]) => nextShown(s, value, file), from);

describe('the count of stats values shown (decision 99)', () => {
  it('is 0 before any value', () => {
    expect(run([[undefined, undefined]]).n).toBe(0);
    expect(run([[undefined, 'a']]).n).toBe(0);
  });

  it('counts each new value once, however often the editor renders it', () => {
    const one = stats(1);
    const two = stats(2);
    expect(
      run([
        [one, 'a'],
        [one, 'a'],
        [two, 'a'],
        [two, 'a'],
      ]).n,
    ).toBe(2);
  });

  it('counts a value equal to the last one when the reader hands a new one', () => {
    expect(
      run([
        [stats(1), 'a'],
        [stats(1), 'a'],
      ]).n,
    ).toBe(2);
  });

  it('counts the retained value that comes before the first progress', () => {
    expect(
      run([
        [stats(5), undefined],
        [stats(6), 'a'],
      ]).n,
    ).toBe(2);
  });

  it('starts again at 0 when the newest progress names another file', () => {
    const last = stats(9);
    const s = run([
      [stats(1), 'a'],
      [stats(2), 'a'],
      [last, 'a'],
      [last, 'b'],
    ]);
    expect(s.n).toBe(0);
    expect(s.file).toBe('b');
    // The old file's last value, rendered again, doesn't count for the new one.
    expect(nextShown(s, last, 'b').n).toBe(0);
    expect(nextShown(s, stats(0), 'b').n).toBe(1);
  });

  it('counts a value that comes with the new file id for the new file', () => {
    expect(
      run([
        [stats(1), 'a'],
        [stats(0), 'b'],
      ]).n,
    ).toBe(1);
  });

  it('keeps the count when progress goes back to naming no file', () => {
    const s = run([
      [stats(1), 'a'],
      [stats(2), undefined],
    ]);
    expect(s.n).toBe(2);
    expect(s.file).toBe('a');
  });

  it('returns the same state for a render with nothing new', () => {
    const s = run([[stats(1), 'a']]);
    expect(nextShown(s, s.last, 'a')).toBe(s);
  });

  it('shows with the summary panel’s thousands separators', () => {
    expect(SUMMARY_TEXT.shown(0)).toBe('Stats updates shown: 0');
    expect(SUMMARY_TEXT.shown(12_345)).toBe('Stats updates shown: 12,345');
  });
});
