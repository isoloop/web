// The editor's `Engine` contract (M9, decisions 13, 26, 27 and 32).
//
// Every engine the editor loads, the TypeScript one now and the WASM, Rust and
// native ones later, implements this interface and passes the conformance
// suite in ./conformance.ts, so they give the same output on the same files.
// The contract is the app's own and isn't published (decision 32). It knows
// nothing of the bus: the engine remote's isolate wires `file.opened`, `query`,
// `parse.*` and `results.page` to these calls.

import type { QueryPlan } from './plan.ts';

/** The longest a `parse` call may run (decision 26): page replies wait at most about this long. */
export const MAX_SLICE_MS = 10;

/** Most lines one `page` call returns. */
export const PAGE_MAX_LINES = 1000;

/**
 * Most characters one page carries, summed over its lines. The bus counts a
 * string at about two bytes a character, so a full page stays near 200 KB,
 * under the 256 KiB a `results.page` reply may be (decision 11).
 */
export const PAGE_MAX_CHARS = 100_000;

/**
 * Most keys each of `byLevel`, `byService` and `fields` in {@link ParseStats}
 * keeps. With keys of at most {@link STATS_MAX_KEY_LENGTH}, the stats stay
 * near 105 KiB as the bus counts them, so they fit in a `parse.stats` record
 * and in a checkpoint, each at most 256 KiB.
 */
export const STATS_MAX_KEYS = 256;

/** The longest key {@link ParseStats} keeps, in UTF-16 code units after unescaping (JavaScript's `length`). */
export const STATS_MAX_KEY_LENGTH = 64;

/**
 * A file to parse. A dropped file is a `File`; a generated or kept one is read
 * from OPFS with `getFile()`. Either way the engine sees a `Blob` and reads it
 * in pieces of at most 1 MB with `slice().arrayBuffer()` (decision 9).
 */
export interface EngineInput {
  /** The `id` from `file.opened`. */
  id: string;
  name: string;
  blob: Blob;
}

/** Why a line isn't a record. Codes, not messages, so every engine reports the same. */
export type ParseErrorReason =
  /** `JSON.parse` would throw on the line. */
  | 'invalid_json'
  /** The line is valid JSON but not an object: an array, a string, a number, `true`, `false` or `null`. */
  | 'not_an_object';

/** One line that isn't a record, as published on `parse.errors`. */
export interface ParseError {
  /** 1-based, as the editor shows it. */
  line: number;
  reason: ParseErrorReason;
}

/** Published on `parse.progress`. */
export interface ParseProgress {
  /** Bytes of the file parsed so far. */
  bytes: number;
  /** Lines parsed so far, blank ones included. */
  lines: number;
  /**
   * The input bytes the current plan's output is made from so far: the
   * output has every record before this byte, and none after (decision 88).
   * It starts again at 0 when `query` sets a plan, and at each `open`, so
   * while the output is built again it can be below `bytes`. Never above
   * `bytes`, never lower than the step before under the same plan and file,
   * and equal to `bytes` when the step says `done`.
   */
  outputBytes: number;
  /** Time spent in `parse` calls since `open`, in ms. Not compared by the suite. */
  ms: number;
  /**
   * After `open(input, from)`: bytes below `from.offset` read again so far,
   * to rebuild what the crash lost (the line index, the output), from 0 to
   * `from.offset`. 0 without a checkpoint. It starts at 0 at each `open`, so
   * the write-up (A9) sums it across crashes (decision 12).
   */
  reparsedBytes: number;
  /**
   * Set on `parse.progress` when the parse stopped and can't go on by
   * itself (decision 78): `open_elsewhere`, another tab holds a file the
   * engine must open (decision 30); `no_space`, storage ran out, which an
   * engine reports by throwing a `DOMException` named `QuotaExceededError`
   * (only that maps to `no_space`); `failed`, any other error, or when the
   * output is lost after the parse.
   * `Engine.parse` never sets it; it throws, and the engine remote publishes
   * the code. Absent otherwise.
   */
  blocked?: ProgressBlocked;
}

/** Why a parse stopped: see {@link ParseProgress.blocked}. */
export type ProgressBlocked = 'open_elsewhere' | 'no_space' | 'failed';

/**
 * Published on `parse.stats`: counts over the records parsed so far.
 *
 * `byLevel`, `byService` and `fields` each keep at most
 * {@link STATS_MAX_KEYS} keys: the first distinct ones in file order, and
 * within a line in the order the keys are written. A key longer than
 * {@link STATS_MAX_KEY_LENGTH} UTF-16 code units is never kept. A count that
 * would go to a key not kept goes to the map's entry in `other` instead. So
 * which keys are kept depends only on the file, and a parse resumed from a
 * checkpoint keeps the same ones. The order of a map's keys isn't part of the
 * contract.
 */
export interface ParseStats {
  /** Lines that are JSON objects. */
  records: number;
  /** Lines that aren't (see {@link ParseError}). */
  errors: number;
  /** Lines that are empty or only whitespace: neither records nor errors. */
  blank: number;
  /** Records by their top-level `level`, for string values only. */
  byLevel: Record<string, number>;
  /** Records by their top-level `service`, for string values only. */
  byService: Record<string, number>;
  /** Records by each top-level key they have, counted once per record when a key repeats. */
  fields: Record<string, number>;
  /**
   * The counts that went to no kept key, one per map: a record whose three
   * top-level keys aren't kept adds 3 to `other.fields`. They count
   * occurrences, not how many keys were left out.
   */
  other: { byLevel: number; byService: number; fields: number };
}

/**
 * Where a parse got to, published on `parse.checkpoint` (decision 27). Plain
 * data, so it travels on the bus and a restarted engine resumes from it. After
 * a resume it never goes back: until the engine passes `offset` again, its
 * steps give the checkpoint it resumed from.
 */
export interface Checkpoint {
  /** The file's `id`; a checkpoint resumes only the file it came from. */
  id: string;
  /** Bytes done: 0 until the first line is done, then always just after a line's `\n`, or the file's end. */
  offset: number;
  /** Lines done, blank ones included. */
  line: number;
  /** The stats at `offset`. */
  stats: ParseStats;
}

/** What one `parse` call did. */
export interface ParseStep {
  /** The input is fully parsed and the output matches the current plan. */
  done: boolean;
  progress: ParseProgress;
  stats: ParseStats;
  /** The errors found in this call only, in line order. */
  errors: ParseError[];
  checkpoint: Checkpoint;
}

export interface PageRequest {
  /** The file's lines as they are, or the current plan's output. */
  of: 'input' | 'output';
  /** 0-based index of the first line. */
  from: number;
  /** How many lines, 1 to {@link PAGE_MAX_LINES}. */
  count: number;
}

/**
 * Why a page has no lines though the plan may have output:
 * `over_memory_cap`, the output in memory passed the engine's cap and was
 * dropped (decision 28). Stats, errors and input pages carry on; a new plan
 * starts the output again. `incomplete_aggregate`, the parse stopped (see
 * {@link ParseProgress.blocked}) before an aggregate had read the whole file,
 * so its counts cover only part of it. An `Engine` never gives that one: the
 * parse loop around it does. More reasons may come, such as a refused read.
 */
export type PageUnavailable = 'over_memory_cap' | 'incomplete_aggregate';

export interface Page {
  of: 'input' | 'output';
  from: number;
  /**
   * Up to `count` lines from `from`, fewer when the next line would take the
   * page past {@link PAGE_MAX_CHARS}, and none when `from` is past `total`.
   * A page always has at least one line when one is there.
   */
  lines: string[];
  /** Indexes, from `from`, of lines cut to {@link PAGE_MAX_CHARS} characters because one was longer. */
  cut: number[];
  /**
   * Lines there are now: during a parse, the lines parsed so far, or output
   * made so far. After `open(input, from)` it may be below `progress.lines`
   * until the parse is done, while the engine reads again below `from`.
   */
  total: number;
  /** Set when the output can't be paged, with `lines` empty and `total` 0. Absent otherwise. */
  unavailable?: PageUnavailable;
}

/**
 * A parser and query engine for NDJSON files.
 *
 * **Lines.** The file is UTF-8 (a leading byte-order mark is dropped, bad bytes
 * decode to U+FFFD), split on `\n`, and a `\r` before the `\n` is dropped. A
 * final `\n` doesn't start another line. A line that is empty or only
 * whitespace is blank; any other line is a record if it is a JSON object by
 * the JSON grammar (RFC 8259), else an error ({@link ParseErrorReason}). By
 * the grammar, not by any one parser: a lone-surrogate escape (`"\ud800"`)
 * is valid, a number out of a double's range (`1e400`, `1e999`) is valid, and of
 * duplicate keys the last wins. Such a number groups as ±Infinity, so `1e400`
 * and `1e999` are one group. It matches no filter, because a plan can't carry
 * Infinity. Source text is taken after UTF-8 decoding.
 *
 * **Output.** Each record in file order, through the current plan (see
 * {@link QueryPlan} for the stages). A plan with no `map` and no `aggregate`
 * outputs the matching records' lines as they are; `map` outputs an object of
 * the picked fields; `aggregate` outputs one line per group, in the order each
 * group's first record appears in the file, which may be partial until the
 * step says `done`. Values are written as their source text in the line, never
 * re-serialised, so every engine gives the same bytes (see {@link QueryPlan}).
 *
 * **Calls.** One at a time: the caller awaits each before the next, and calls
 * `page` between `parse` calls while a parse runs.
 */
export interface Engine {
  /**
   * Starts on a file, dropping any file opened before. With a checkpoint from
   * the same file, it resumes there: stats, `progress.bytes` and
   * `progress.lines` carry on from it (never lower), only errors after its
   * line are reported, and `progress.reparsedBytes` counts what is read again
   * below it. The re-read happens in `parse`'s slices, never inside `open`,
   * and until it passes `from` the step's checkpoint stays `from`. Pages and output are complete again by the time `parse` says
   * `done`. It throws for a checkpoint from another file.
   */
  open(input: EngineInput, from?: Checkpoint): Promise<void>;
  /**
   * Sets the plan: output starts again and later `parse` calls rebuild it over
   * every record, parsed or not. It throws a `TypeError` for a plan
   * `checkPlan` refuses. Kept across `open`; before the first call the plan is
   * `{}`, every record as it is.
   */
  query(plan: QueryPlan): void;
  /**
   * Does the next piece of work: parsing the file, then making the output.
   * It starts no new work after `sliceMs` (at most {@link MAX_SLICE_MS}, the
   * default), so one read of at most 1 MB or one line may run past it.
   * Throws a `RangeError` for a slice outside 1 to {@link MAX_SLICE_MS}.
   * An engine that runs out of storage throws a `DOMException` named
   * `QuotaExceededError`, also where the browser only writes less than it
   * was given, as Firefox's sync access handle does at the quota.
   */
  parse(options?: { sliceMs?: number }): Promise<ParseStep>;
  page(request: PageRequest): Promise<Page>;
  /** Lets go of the file. `page` and `parse` throw until the next `open`. */
  close(): Promise<void>;
}
