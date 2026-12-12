import type { LineError } from 'editor-contracts';
import { describe, expect, it } from 'vitest';
import {
  addError,
  addProgress,
  NO_ERRORS,
  seenErrors,
  SHOWN_ERRORS,
  shownErrors,
  type ErrorList,
} from './errors.ts';

const error = (id: string | undefined, line: number): LineError => ({
  ...(id === undefined ? {} : { id }),
  line,
  reason: 'invalid_json',
});
/** Errors of file `id` (none for no id) on `lines`, in order. */
const add = (list: ErrorList, id: string | undefined, lines: readonly number[]): ErrorList =>
  lines.reduce((had, line) => addError(had, error(id, line)), list);
const lines = (list: ErrorList): number[] => shownErrors(list).map((e) => e.line);
const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('the error list (decision 81)', () => {
  it('keeps one entry per line when a restarted engine reports errors again', () => {
    let list = addProgress(add(NO_ERRORS, 'a', [3, 7, 12]), 'a');
    list = addProgress(add(list, 'a', [20, 31]), 'a');
    // The engine restarts from a checkpoint at line 10 and reports from there again.
    list = addProgress(add(list, 'a', [12, 20, 31, 40]), 'a');
    expect(lines(list)).toEqual([3, 7, 12, 20, 31, 40]);
    expect(seenErrors(list)).toBe(6);
  });

  it(`keeps the first ${SHOWN_ERRORS} lines of the file, and counts them all`, () => {
    let list = NO_ERRORS;
    for (let line = 1; line <= 1_000; line += 1) {
      list = addError(list, error('a', line * 2));
      if (line % 50 === 0) list = addProgress(list, 'a');
    }
    expect(lines(list)).toEqual(Array.from({ length: SHOWN_ERRORS }, (_, i) => (i + 1) * 2));
    expect(seenErrors(list)).toBe(1_000);
  });

  // U1, U1b and U1c: a new file's errors on lines the last file had.
  it('lists a new file’s errors on the same lines as the last file’s', () => {
    let list = addProgress(add(NO_ERRORS, 'a', [3, 5]), 'a');
    list = addProgress(add(list, 'b', [3, 5]), 'b');
    expect(list.id).toBe('b');
    expect(lines(list)).toEqual([3, 5]);
    expect(seenErrors(list)).toBe(2);
  });

  it('lists a new file’s errors when some lines overlap the last file’s', () => {
    let list = addProgress(add(NO_ERRORS, 'a', [2, 4, 6]), 'a');
    list = addProgress(add(list, 'b', [1, 4, 9]), 'b');
    expect(lines(list)).toEqual([1, 4, 9]);
  });

  it(`lists a new file’s errors after a last file with a full list`, () => {
    let list = addProgress(add(NO_ERRORS, 'a', range(1, 500)), 'a');
    expect(lines(list)).toEqual(range(1, SHOWN_ERRORS));
    // The new file's errors come before its first progress record.
    list = add(list, 'b', [50, 700]);
    list = addProgress(list, 'b');
    expect(lines(list)).toEqual([50, 700]);
    expect(seenErrors(list)).toBe(2);
  });

  it('ignores a late error of a file opened before', () => {
    let list = addProgress(add(NO_ERRORS, 'a', [1]), 'a');
    list = addProgress(add(list, 'b', [2]), 'b');
    expect(add(list, 'a', [3])).toBe(list);
    expect(lines(list)).toEqual([2]);
  });

  it('fills again from the topic after the editor restarts, with the open file’s errors only', () => {
    // What the topic still holds: the end of an older file's errors, then the open file's.
    let list = add(NO_ERRORS, 'old', range(900, 950));
    list = add(list, 'open', [4, 8, 15]);
    expect(lines(list)).toEqual([]);
    list = addProgress(list, 'open');
    expect(lines(list)).toEqual([4, 8, 15]);
    expect(seenErrors(list)).toBe(3);
  });

  it('counts fewer lines than the summary when the topic dropped the file’s first errors', () => {
    // A restart mid-parse: the topic holds only the last of 5,000 errors.
    const list = addProgress(add(NO_ERRORS, 'a', range(4_001, 5_000)), 'a');
    expect(lines(list)[0]).toBe(4_001);
    expect(seenErrors(list)).toBe(1_000);
  });

  it('counts errors with no id for the file the next progress record names', () => {
    let list = addProgress(add(NO_ERRORS, undefined, [5, 9]), 'a');
    // The new file's first errors go out just before its first progress record.
    list = add(list, undefined, [1, 2]);
    list = addProgress(list, 'b');
    expect(list.id).toBe('b');
    expect(lines(list)).toEqual([1, 2]);
    // A new file with no errors empties the list.
    expect(lines(addProgress(list, 'c'))).toEqual([]);
  });

  it('changes nothing for a progress record with no id', () => {
    const list = add(NO_ERRORS, 'a', [4]);
    expect(addProgress(list, undefined)).toBe(list);
  });
});
