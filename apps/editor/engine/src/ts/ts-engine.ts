// The TypeScript engine (M9 A3): the `Engine` contract over a `Blob` read in
// 1 MB pieces (decision 9). It keeps no line in memory: a line index of byte
// offsets serves input pages from the file itself, and the output goes to an
// OutputStore, OPFS or memory (decisions 11 and 28). An aggregate's groups
// stay in memory, capped like memory output.
//
// One pass reads the file: each line goes into the index, then the stats and
// errors, then the output, with one `JSON.parse`. A new plan builds the
// output again from the first line, reading the parsed lines back through
// the index before the pass goes on. After `open(input, from)` the pass
// starts at the file's start and stays quiet up to the checkpoint's line,
// rebuilding the index and the output without counting anything twice.

import { MEMORY_MAX_BYTES } from 'editor-contracts';
import {
  MAX_SLICE_MS,
  PAGE_MAX_LINES,
  type Checkpoint,
  type Engine,
  type EngineInput,
  type Page,
  type ParseError,
  type ParseStep,
} from '../contract/engine.ts';
import {
  checkPlan,
  groupKey,
  isJsonObject,
  matches,
  project,
  readPath,
  type QueryPlan,
} from '../contract/plan.ts';
import { sourceAt } from '../contract/source.ts';
import { LineIndex } from './line-index.ts';
import { createMemoryOutput, utf8Length, type OutputStore } from './output.ts';
import { pageOfBytes, pageOfStrings } from './pages.ts';
import { StatsCounter } from './stats.ts';

/** The most read from the file at once (decision 9). */
export const PIECE_BYTES = 1 << 20;
const NEWLINE = 0x0a;
/** Lines handled between looks at the clock. */
const BATCH = 16;

export interface TsEngineOptions {
  /** Where a file's output goes. Default: memory, capped at `memoryMaxBytes`. */
  openOutput?: (fileId: string) => Promise<OutputStore>;
  /** The most an aggregate's groups, or output in memory, may take. Default `MEMORY_MAX_BYTES` (`editor-contracts`), 60 MiB. */
  memoryMaxBytes?: number;
}

type JsonObject = Record<string, unknown>;

/** A group of an aggregate: its first record's values as output text, and its count. */
interface Group {
  head: string;
  count: number;
}

/** Bytes of the file read so far, as lines: a buffer and where it starts in the file. */
interface Reader {
  buffer: Uint8Array;
  /** The file offset of `buffer[0]`. */
  base: number;
  /** Where the next line starts in `buffer`. */
  at: number;
  /** The file offset the next read starts at. */
  next: number;
}

const newReader = (from = 0): Reader => ({
  buffer: new Uint8Array(0),
  base: from,
  at: 0,
  next: from,
});

const fieldText = (path: string, source: string): string => `${JSON.stringify(path)}:${source}`;

/** Parses one line's text: a record's value, or why it isn't one, or blank. */
function readRecord(text: string): JsonObject | ParseError['reason'] | 'blank' {
  if (text.trim() === '') return 'blank';
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return 'invalid_json';
  }
  return isJsonObject(value) ? value : 'not_an_object';
}

export function createTsEngine(options: TsEngineOptions = {}): Engine {
  const memoryMaxBytes = options.memoryMaxBytes ?? MEMORY_MAX_BYTES;
  const openOutput = options.openOutput ?? (async () => createMemoryOutput(memoryMaxBytes));
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  let plan: QueryPlan = {};

  // The open file and how far the pass got.
  let input: EngineInput | undefined;
  let reader = newReader();
  const index = new LineIndex();
  let stats = new StatsCounter();
  /** The checkpoint this parse resumed from: lines up to its line are read again quietly. */
  let resumed: Checkpoint | undefined;
  let ms = 0;

  // The output of the current plan, built up to line `outLine`.
  let store: OutputStore | undefined;
  let outLine = 0;
  let pending: string[] = [];
  let groups: Group[] = [];
  let groupByKey = new Map<string, Group>();
  let groupBytes = 0;
  let groupsFull = false;
  /** The plan changed since the store was last emptied. */
  let stale = false;
  /**
   * What writing one output line to the store took, in ms, from the last
   * slices. A slice stops parsing early enough for its output to be written
   * within `sliceMs` too, keeping at most half of it for that. It starts at
   * about what a line of a few hundred bytes takes, so the first slice keeps
   * to its time as well.
   */
  let flushMsPerLine = 0.0005;

  const openFile = (): EngineInput => {
    if (!input) throw new Error('no file is open');
    return input;
  };

  const decodeLine = (bytes: Uint8Array, line: number): string => {
    let text = decoder.decode(bytes.at(-1) === NEWLINE ? bytes.subarray(0, -1) : bytes);
    if (line === 0 && text.startsWith('﻿')) text = text.slice(1);
    if (text.endsWith('\r')) text = text.slice(0, -1);
    return text;
  };

  const resetOutput = (): void => {
    outLine = 0;
    pending = [];
    groups = [];
    groupByKey = new Map();
    groupBytes = 0;
    groupsFull = false;
    stale = true;
  };

  /** Empties the store after a plan change, before anything reads or writes it. */
  const settle = async (): Promise<void> => {
    if (!stale) return;
    stale = false;
    await store?.clear();
  };

  const flush = async (): Promise<void> => {
    if (pending.length === 0) return;
    const lines = pending;
    pending = [];
    try {
      await store?.append(lines);
    } catch (e) {
      // Kept for the next call, so a write refused once (a second tab) loses nothing.
      pending = [...lines, ...pending];
      throw e;
    }
  };

  /** Runs the plan on a record, the next one in the output. */
  const output = (text: string, value: JsonObject): void => {
    if (!matches(value, plan)) return;
    if (!plan.aggregate) {
      pending.push(plan.map ? project(text, plan.map) : text);
      return;
    }
    if (groupsFull) return;
    const groupBy = plan.groupBy ?? [];
    const key = groupKey(value, groupBy);
    const group = groupByKey.get(key);
    if (group) {
      group.count += 1;
      return;
    }
    const head = groupBy
      .map((path) => {
        const at = readPath(value, path);
        const scalar = at !== null && at !== undefined && typeof at !== 'object';
        return fieldText(path, (scalar && sourceAt(text, path)) || 'null');
      })
      .join(',');
    groupBytes += utf8Length(head) + 32;
    if (groupBytes > memoryMaxBytes) {
      groupsFull = true;
      groups = [];
      groupByKey = new Map();
      return;
    }
    const created = { head, count: 1 };
    groups.push(created);
    groupByKey.set(key, created);
  };

  const groupLine = (group: Group | undefined): string => {
    const parts = group?.head ? [group.head] : [];
    for (const name of Object.keys(plan.aggregate ?? {}))
      parts.push(fieldText(name, String(group?.count ?? 0)));
    return `{${parts.join(',')}}`;
  };

  const outputTotal = (): number => {
    if (!plan.aggregate) return store?.total ?? 0;
    if (!plan.groupBy) return 1;
    return groups.length;
  };

  /** The next line in the reader, or undefined when it needs another piece. */
  const nextLine = (file: EngineInput, r: Reader): Uint8Array | undefined => {
    const end = r.buffer.indexOf(NEWLINE, r.at);
    if (end >= 0) {
      const bytes = r.buffer.subarray(r.at, end + 1);
      r.at = end + 1;
      return bytes;
    }
    // The last line, with no `\n` after it.
    if (r.next >= file.blob.size && r.at < r.buffer.length) {
      const bytes = r.buffer.subarray(r.at);
      r.at = r.buffer.length;
      return bytes;
    }
    return undefined;
  };

  /** Reads the next piece, up to `limit`, keeping the unfinished line before it. */
  const readPiece = async (file: EngineInput, r: Reader, limit: number): Promise<void> => {
    const end = Math.min(r.next + PIECE_BYTES, limit);
    const piece = new Uint8Array(await file.blob.slice(r.next, end).arrayBuffer());
    const rest = r.buffer.subarray(r.at);
    const buffer = new Uint8Array(rest.length + piece.length);
    buffer.set(rest);
    buffer.set(piece, rest.length);
    r.base += r.at;
    r.buffer = buffer;
    r.at = 0;
    r.next = end;
  };

  /** Lines parsed so far: those the index has. */
  const parsedBytes = (): number => reader.base + reader.at;

  /** Parses the next line of the file into the index, the stats, the errors and the output. */
  const parseLine = (bytes: Uint8Array, errors: ParseError[]): void => {
    const line = index.length;
    const text = decodeLine(bytes, line);
    index.push(parsedBytes());
    const quiet = line < (resumed?.line ?? 0);
    const result = readRecord(text);
    const outputNow = outLine === line;
    if (outputNow) outLine = line + 1;
    if (result === 'blank') {
      if (!quiet) stats.blank += 1;
      return;
    }
    if (typeof result === 'string') {
      if (!quiet) {
        stats.errors += 1;
        errors.push({ line: line + 1, reason: result });
      }
      return;
    }
    if (!quiet) stats.addRecord(text, result);
    if (outputNow) output(text, result);
  };

  /** Catches the output up on lines already parsed, after a plan change. */
  let catchUp: Reader | undefined;
  const catchUpLine = async (file: EngineInput): Promise<void> => {
    const until = index.end(index.length - 1);
    catchUp ??= newReader(index.start(outLine));
    let bytes = nextLine(file, catchUp);
    if (!bytes) {
      await readPiece(file, catchUp, until);
      bytes = nextLine(file, catchUp);
    }
    if (!bytes) return;
    const text = decodeLine(bytes, outLine);
    outLine += 1;
    const result = readRecord(text);
    if (typeof result !== 'string') output(text, result);
    if (outLine >= index.length) catchUp = undefined;
  };

  /** The input bytes the output is made from: up to the line it has reached. */
  const outputBytes = (): number => (outLine < index.length ? index.start(outLine) : parsedBytes());

  /** Still below the checkpoint it resumed from: report that one, never less. */
  const behind = (): Checkpoint | undefined =>
    resumed && parsedBytes() < resumed.offset ? resumed : undefined;

  const closeStore = async (): Promise<void> => {
    const old = store;
    store = undefined;
    await old?.close();
  };

  return {
    async open(next, from) {
      if (from && from.id !== next.id)
        throw new Error(`checkpoint is for ${from.id}, not ${next.id}`);
      // No file is open until the new one's output store is: an open that
      // fails leaves none, rather than a file with nowhere for its output.
      input = undefined;
      await closeStore();
      reader = newReader();
      index.clear();
      stats = new StatsCounter(from?.stats);
      resumed = from && structuredClone(from);
      ms = 0;
      catchUp = undefined;
      resetOutput();
      store = await openOutput(next.id);
      stale = false;
      input = next;
    },

    query(next) {
      const problems = checkPlan(next);
      if (problems.length > 0) throw new TypeError(`invalid plan: ${problems.join('; ')}`);
      plan = structuredClone(next);
      catchUp = undefined;
      resetOutput();
    },

    async parse(slice) {
      const file = openFile();
      const sliceMs = slice?.sliceMs ?? MAX_SLICE_MS;
      if (!(sliceMs >= 1 && sliceMs <= MAX_SLICE_MS))
        throw new RangeError(`sliceMs must be 1 to ${MAX_SLICE_MS}, not ${sliceMs}`);
      const started = performance.now();
      await settle();
      const errors: ParseError[] = [];
      let done = false;

      // A write can cost more than a slice however few lines it gets (opening
      // a sync access handle); what's kept for it stops at half the slice, or
      // each slice would parse fewer lines than the last.
      while (
        performance.now() - started + Math.min(pending.length * flushMsPerLine, sliceMs / 2) <
        sliceMs
      ) {
        if (outLine < index.length) {
          for (let n = 0; n < BATCH && outLine < index.length; n += 1)
            // oxlint-disable-next-line eslint/no-await-in-loop -- a piece at a time, within the slice
            await catchUpLine(file);
          continue;
        }
        let bytes = nextLine(file, reader);
        if (!bytes && reader.next < file.blob.size) {
          // oxlint-disable-next-line eslint/no-await-in-loop -- a piece at a time, within the slice
          await readPiece(file, reader, file.blob.size);
          bytes = nextLine(file, reader);
          // A line can end past this piece, or span several (\r\n across
          // two pieces included): read on, slice by slice, until it ends.
          if (!bytes && reader.next < file.blob.size) continue;
        }
        if (!bytes) {
          done = true;
          break;
        }
        parseLine(bytes, errors);
        for (let n = 1; n < BATCH; n += 1) {
          const more = nextLine(file, reader);
          if (!more) break;
          parseLine(more, errors);
        }
      }
      const lines = pending.length;
      const flushStarted = performance.now();
      await flush();
      if (lines > 0)
        flushMsPerLine = (flushMsPerLine + (performance.now() - flushStarted) / lines) / 2;

      ms += performance.now() - started;
      const ahead = behind();
      const now = stats.toStats();
      const checkpoint: Checkpoint = ahead
        ? structuredClone(ahead)
        : { id: file.id, offset: parsedBytes(), line: index.length, stats: now };
      return {
        done,
        progress: {
          bytes: ahead?.offset ?? parsedBytes(),
          lines: ahead?.line ?? index.length,
          outputBytes: outputBytes(),
          ms,
          reparsedBytes: Math.min(parsedBytes(), resumed?.offset ?? 0),
        },
        stats: ahead ? structuredClone(ahead.stats) : now,
        errors,
        checkpoint,
      } satisfies ParseStep;
    },

    async page(request): Promise<Page> {
      const file = openFile();
      const { of, from, count } = request;
      if (!Number.isInteger(from) || from < 0)
        throw new RangeError(`from must be 0 or more, not ${from}`);
      if (!Number.isInteger(count) || count < 1 || count > PAGE_MAX_LINES)
        throw new RangeError(`count must be 1 to ${PAGE_MAX_LINES}, not ${count}`);
      if (of === 'input') {
        const total = index.length;
        const lines = await pageOfBytes(
          {
            read: async (start, end) =>
              new Uint8Array(await file.blob.slice(start, end).arrayBuffer()),
            start: (line) => index.start(line),
            end: (line) => index.end(line),
            decode: decodeLine,
          },
          from,
          count,
          total,
        );
        return { of, from, ...lines, total };
      }
      await settle();
      if (plan.aggregate ? groupsFull : store?.full)
        return { of, from, lines: [], cut: [], total: 0, unavailable: 'over_memory_cap' };
      const total = outputTotal();
      if (!plan.aggregate) {
        const lines = await (store?.page(from, count) ?? { lines: [], cut: [] });
        return { of, from, ...lines, total };
      }
      const lines = pageOfStrings(from, count, total, (at) => groupLine(groups[at]));
      return { of, from, ...lines, total };
    },

    async close() {
      input = undefined;
      reader = newReader();
      index.clear();
      catchUp = undefined;
      resetOutput();
      await closeStore();
    },
  };
}
