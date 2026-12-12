import type { LineError } from 'editor-contracts';
import { describe, expect, it } from 'vitest';
import {
  addError,
  addProgress,
  NO_ERRORS,
  SHOWN_ERRORS,
  shownErrors,
  type ErrorList,
} from './errors.ts';

const error = (line: number): LineError => ({ line, reason: 'invalid_json' });
const add = (list: ErrorList, lines: readonly number[]): ErrorList =>
  lines.reduce((had, line) => addError(had, error(line)), list);
const lines = (list: ErrorList): number[] => shownErrors(list).map((e) => e.line);

describe('the error list (decision 81)', () => {
  it('keeps one entry per line when a restarted engine reports errors again', () => {
    let list = addProgress(add(NO_ERRORS, [3, 7, 12]), 'a');
    list = addProgress(add(list, [20, 31]), 'a');
    // The engine restarts from a checkpoint at line 10 and reports from there again.
    list = addProgress(add(list, [12, 20, 31, 40]), 'a');
    expect(lines(list)).toEqual([3, 7, 12, 20, 31, 40]);
  });

  it(`keeps the first ${SHOWN_ERRORS} lines of the file`, () => {
    let list = NO_ERRORS;
    for (let line = 1; line <= 1_000; line += 1) {
      list = addError(list, error(line * 2));
      if (line % 50 === 0) list = addProgress(list, 'a');
    }
    expect(lines(list)).toEqual(Array.from({ length: SHOWN_ERRORS }, (_, i) => (i + 1) * 2));
    // A repeat of an earlier line, after a restart, still finds its place.
    expect(lines(addError(list, error(1)))[0]).toBe(1);
  });

  it("keeps the errors that came before a new file's first progress, and drops the last file's", () => {
    let list = addProgress(add(NO_ERRORS, [5, 9]), 'a');
    // The new file's first errors go out just before its first progress record.
    list = add(list, [1, 2]);
    list = addProgress(list, 'b');
    expect(list.id).toBe('b');
    expect(lines(list)).toEqual([1, 2]);
    // A new file with no errors empties the list.
    expect(lines(addProgress(list, 'c'))).toEqual([]);
  });

  it('changes nothing for a progress record with no id', () => {
    const list = add(NO_ERRORS, [4]);
    expect(addProgress(list, undefined)).toBe(list);
  });
});
