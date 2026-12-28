import type { LineError } from 'editor-contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addError,
  addProgress,
  MISSED_AFTER_MS,
  missedNote,
  missingFirst,
  NO_ERRORS,
  parseDone,
  saysNone,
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
  });

  it(`keeps the first ${SHOWN_ERRORS} lines of the file`, () => {
    let list = NO_ERRORS;
    for (let line = 1; line <= 1_000; line += 1) {
      list = addError(list, error('a', line * 2));
      if (line % 50 === 0) list = addProgress(list, 'a');
    }
    expect(lines(list)).toEqual(Array.from({ length: SHOWN_ERRORS }, (_, i) => (i + 1) * 2));
  });

  // U1, U1b and U1c: a new file's errors on lines the last file had.
  it('lists a new file’s errors on the same lines as the last file’s', () => {
    let list = addProgress(add(NO_ERRORS, 'a', [3, 5]), 'a');
    list = addProgress(add(list, 'b', [3, 5]), 'b');
    expect(list.id).toBe('b');
    expect(lines(list)).toEqual([3, 5]);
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

/** Shown errors on lines 1 to `n`. */
const shownOf = (n: number): readonly LineError[] =>
  range(1, n).map((line) => ({ line, reason: 'invalid_json' }));
const list98 = shownOf(98);
const list100 = shownOf(100);
const list60 = shownOf(60);
const list61 = shownOf(61);

describe('the note that the list is missing errors', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it(`says so for a list short of the file’s first ${SHOWN_ERRORS} once the parse is done, and not before`, () => {
    // 5,000 lines with errors, of which the list got 60.
    expect(missingFirst(60, 5_000, false)).toBe(false);
    expect(missingFirst(60, 5_000, true)).toBe(true);
    // 3 lines with errors, of which the list got 2.
    expect(missingFirst(2, 3, false)).toBe(false);
    expect(missingFirst(2, 3, true)).toBe(true);
  });

  it('says nothing for a whole list, or before the summary has a count', () => {
    expect(missingFirst(SHOWN_ERRORS, 5_000, true)).toBe(false);
    expect(missingFirst(3, 3, true)).toBe(false);
    expect(missingFirst(0, 0, true)).toBe(false);
    expect(missingFirst(0, undefined, true)).toBe(false);
  });

  it('shows no note for errors that come just after the parse is done', () => {
    vi.useFakeTimers();
    const shown: boolean[] = [];
    const note = missedNote(MISSED_AFTER_MS, (missed) => shown.push(missed));
    // The progress record that says the parse is done comes first, with 98 of 100 errors…
    note.update(missingFirst(98, 100, true), 'a', list98);
    vi.advanceTimersByTime(MISSED_AFTER_MS - 1);
    // …and the last two come just after it.
    note.update(missingFirst(100, 100, true), 'a', list100);
    vi.advanceTimersByTime(MISSED_AFTER_MS * 10);
    expect(shown).not.toContain(true);
  });

  it(`shows the note once the list has stayed short for ${MISSED_AFTER_MS} ms`, () => {
    vi.useFakeTimers();
    let missed = false;
    const note = missedNote(MISSED_AFTER_MS, (on) => {
      missed = on;
    });
    note.update(missingFirst(60, 5_000, true), 'a', list60);
    vi.advanceTimersByTime(MISSED_AFTER_MS - 1);
    expect(missed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(missed).toBe(true);
    // An error that comes later hides it while the wait starts again.
    note.update(missingFirst(61, 5_000, true), 'a', list61);
    expect(missed).toBe(false);
    note.stop();
    vi.advanceTimersByTime(MISSED_AFTER_MS);
    expect(missed).toBe(false);
  });

  it('keeps waiting, and keeps the note, through progress and stats for the same file', () => {
    vi.useFakeTimers();
    let missed = false;
    const note = missedNote(MISSED_AFTER_MS, (on) => {
      missed = on;
    });
    note.update(true, 'a', list60);
    vi.advanceTimersByTime(MISSED_AFTER_MS - 1);
    // A progress or stats record for the same file, as a new query after the parse sends:
    // nothing that counts changed, so the wait goes on…
    note.update(true, 'a', list60);
    vi.advanceTimersByTime(1);
    expect(missed).toBe(true);
    // …and a note shown stays.
    note.update(true, 'a', list60);
    expect(missed).toBe(true);
    // Another file starts again.
    note.update(true, 'b', list60);
    expect(missed).toBe(false);
    note.stop();
  });

  it('counts a parse as done only at the file’s end, and not once it stopped', () => {
    expect(parseDone(undefined)).toBe(false);
    expect(parseDone({ bytes: 10 })).toBe(false);
    expect(parseDone({ size: 100, bytes: 99 })).toBe(false);
    expect(parseDone({ size: 100, bytes: 100 })).toBe(true);
    // A stop keeps the progress it had: at the file's end it still isn't done,
    // so a short list then shows no note.
    const blocked = { size: 100, bytes: 100, blocked: 'failed' };
    expect(parseDone(blocked)).toBe(false);
    expect(missingFirst(2, 50, parseDone(blocked))).toBe(false);
    // An engine that went down for good after the end doesn't undo it; one partway hasn't reached it.
    expect(parseDone({ size: 100, bytes: 100, blocked: 'engine_down' })).toBe(true);
    expect(parseDone({ size: 100, bytes: 99, blocked: 'engine_down' })).toBe(false);
  });

  it('says "No errors" only while the summary counts none', () => {
    expect(saysNone(0, undefined, false)).toBe(true);
    expect(saysNone(0, 0, false)).toBe(true);
    // Errors counted, none listed yet: an empty list, then the note.
    expect(saysNone(0, 50, false)).toBe(false);
    expect(saysNone(0, 50, true)).toBe(false);
    expect(saysNone(3, 3, false)).toBe(false);
  });
});
