// A stub engine: the plainest code that passes the conformance suite, so the
// suite was checked before the TypeScript engine (A3) existed. It keeps
// every line and record in memory, which is fine for the 1 and 10 MB fixtures
// and nothing bigger; the real engine keeps a line index and writes its output
// to OPFS (decisions 9, 11 and 28).

import { MEMORY_MAX_BYTES } from 'editor-contracts';
import {
  MAX_SLICE_MS,
  PAGE_MAX_CHARS,
  PAGE_MAX_LINES,
  STATS_MAX_KEY_LENGTH,
  STATS_MAX_KEYS,
  type Checkpoint,
  type Engine,
  type EngineInput,
  type Page,
  type PageRequest,
  type ParseError,
  type ParseStats,
  type ParseStep,
} from '../contract/engine.ts';
import {
  checkPlan,
  groupKey,
  groupLine,
  isJsonObject,
  matches,
  project,
  type QueryPlan,
} from '../contract/plan.ts';
import { keysInOrder } from '../contract/source.ts';

const PIECE_BYTES = 1 << 20;
const NEWLINE = 0x0a;
/**
 * Lines or records handled between looks at the clock. Few, so a 1 ms slice
 * ends near 1 ms on a slow machine too.
 */
const BATCH = 16;

type JsonObject = Record<string, unknown>;

interface Group {
  first: { raw: string; value: JsonObject };
  count: number;
}

const emptyStats = (): ParseStats => ({
  records: 0,
  errors: 0,
  blank: 0,
  byLevel: {},
  byService: {},
  fields: {},
  other: { byLevel: 0, byService: 0, fields: 0 },
});

/** Counts `key` in `stats[map]` while the map has room or already has it, else in `stats.other`. */
const bump = (stats: ParseStats, map: 'byLevel' | 'byService' | 'fields', key: string): void => {
  const counts = stats[map];
  if (Object.hasOwn(counts, key)) counts[key] = (counts[key] ?? 0) + 1;
  // A new key as an own property: `counts[key] = 1` would set the prototype for "__proto__".
  else if (Object.keys(counts).length < STATS_MAX_KEYS && key.length <= STATS_MAX_KEY_LENGTH)
    Object.defineProperty(counts, key, {
      value: 1,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  else stats.other[map] += 1;
};

export interface StubEngineOptions {
  /** The most its output or groups may take, as UTF-8 bytes. Default `MEMORY_MAX_BYTES`, 60 MiB. */
  memoryMaxBytes?: number;
}

export function createStubEngine({
  memoryMaxBytes = MEMORY_MAX_BYTES,
}: StubEngineOptions = {}): Engine {
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const encoder = new TextEncoder();
  let plan: QueryPlan = {};

  // The open file and how far the parse got.
  let input: EngineInput | undefined;
  let readOffset = 0;
  let carry = new Uint8Array(0);
  let pending: Uint8Array[] = [];
  let doneOffset = 0;
  let lines: string[] = [];
  /** The records parsed, with where each line starts in the file. */
  let records: { raw: string; value: JsonObject; start: number }[] = [];
  let stats = emptyStats();
  /** The checkpoint this parse resumed from: lines up to its line are parsed again quietly. */
  let resumed: Checkpoint | undefined;
  let ms = 0;

  // The output for the current plan.
  let outputFrom = 0;
  let outputLines: string[] = [];
  let groups = new Map<string, Group>();
  /** Bytes the output or the groups take, until past the cap: then they're dropped. */
  let outputBytes = 0;
  let overCap = false;

  const resetOutput = (): void => {
    outputFrom = 0;
    outputLines = [];
    groups = new Map();
    outputBytes = 0;
    overCap = false;
  };

  /** Counts `text` against the cap, and drops the output once past it. */
  const take = (text: string): boolean => {
    outputBytes += encoder.encode(text).length + 1;
    if (outputBytes <= memoryMaxBytes) return true;
    overCap = true;
    outputLines = [];
    groups = new Map();
    return false;
  };

  const openFile = (): EngineInput => {
    if (!input) throw new Error('no file is open');
    return input;
  };

  const handleLine = (bytes: Uint8Array, errors: ParseError[], start: number): void => {
    const end = bytes.at(-1) === NEWLINE ? bytes.length - 1 : bytes.length;
    let text = decoder.decode(bytes.subarray(0, end));
    if (lines.length === 0 && text.startsWith('﻿')) text = text.slice(1);
    if (text.endsWith('\r')) text = text.slice(0, -1);
    lines.push(text);
    const line = lines.length;
    const quiet = line <= (resumed?.line ?? 0);

    if (text.trim() === '') {
      if (!quiet) stats.blank += 1;
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      if (!quiet) {
        stats.errors += 1;
        errors.push({ line, reason: 'invalid_json' });
      }
      return;
    }
    if (!isJsonObject(value)) {
      if (!quiet) {
        stats.errors += 1;
        errors.push({ line, reason: 'not_an_object' });
      }
      return;
    }
    const record = value;
    records.push({ raw: text, value: record, start });
    if (quiet) return;
    stats.records += 1;
    if (typeof record['level'] === 'string') bump(stats, 'byLevel', record['level']);
    if (typeof record['service'] === 'string') bump(stats, 'byService', record['service']);
    // In the order written: Object.keys puts integer-like keys first.
    for (const key of keysInOrder(text)) bump(stats, 'fields', key);
  };

  const readPiece = async (file: EngineInput): Promise<void> => {
    const end = Math.min(readOffset + PIECE_BYTES, file.blob.size);
    const piece = new Uint8Array(await file.blob.slice(readOffset, end).arrayBuffer());
    readOffset = end;
    const bytes = new Uint8Array(carry.length + piece.length);
    bytes.set(carry);
    bytes.set(piece, carry.length);
    let start = 0;
    for (let i = 0; i < bytes.length; i += 1) {
      if (bytes[i] === NEWLINE) {
        pending.push(bytes.subarray(start, i + 1));
        start = i + 1;
      }
    }
    carry = bytes.slice(start);
    // The last line, with no `\n` after it.
    if (readOffset === file.blob.size && carry.length > 0) {
      pending.push(carry);
      carry = new Uint8Array(0);
    }
  };

  const advanceOutput = (): void => {
    const end = Math.min(outputFrom + BATCH * 4, records.length);
    for (; outputFrom < end; outputFrom += 1) {
      const record = records[outputFrom];
      if (!record || overCap || !matches(record.value, plan)) continue;
      if (plan.aggregate) {
        const key = groupKey(record.value, plan.groupBy ?? []);
        const group = groups.get(key);
        if (group) group.count += 1;
        else if (take(key)) groups.set(key, { first: record, count: 1 });
      } else {
        const line = plan.map ? project(record.raw, plan.map) : record.raw;
        if (take(line)) outputLines.push(line);
      }
    }
  };

  const outputAt = (index: number): string | undefined => {
    if (!plan.aggregate) return outputLines[index];
    // With no groupBy there's always one line, a count of 0 included.
    if (!plan.groupBy) {
      const only = groups.values().next().value;
      return index === 0 ? groupLine(only?.first, plan, only?.count ?? 0) : undefined;
    }
    // Groups are few next to records; the stub builds the lines when asked.
    const group = [...groups.values()][index];
    return group && groupLine(group.first, plan, group.count);
  };

  const outputTotal = (): number => {
    if (!plan.aggregate) return outputLines.length;
    return plan.groupBy ? groups.size : 1;
  };

  /** Still below the checkpoint it resumed from: report that one, never less. */
  const behind = (): Checkpoint | undefined =>
    resumed && doneOffset < resumed.offset ? resumed : undefined;

  const checkpoint = (file: EngineInput): Checkpoint =>
    structuredClone(behind() ?? { id: file.id, offset: doneOffset, line: lines.length, stats });

  return {
    async open(next, from) {
      if (from && from.id !== next.id)
        throw new Error(`checkpoint is for ${from.id}, not ${next.id}`);
      input = next;
      readOffset = 0;
      carry = new Uint8Array(0);
      pending = [];
      doneOffset = 0;
      lines = [];
      records = [];
      stats = from ? structuredClone(from.stats) : emptyStats();
      resumed = from && structuredClone(from);
      ms = 0;
      resetOutput();
    },

    query(next) {
      const problems = checkPlan(next);
      if (problems.length > 0) throw new TypeError(`invalid plan: ${problems.join('; ')}`);
      plan = structuredClone(next);
      resetOutput();
    },

    async parse(options) {
      const file = openFile();
      const sliceMs = options?.sliceMs ?? MAX_SLICE_MS;
      if (!(sliceMs >= 1 && sliceMs <= MAX_SLICE_MS))
        throw new RangeError(`sliceMs must be 1 to ${MAX_SLICE_MS}, not ${sliceMs}`);
      const started = performance.now();
      const errors: ParseError[] = [];
      let done = false;

      while (performance.now() - started < sliceMs) {
        if (outputFrom < records.length) {
          advanceOutput();
        } else if (pending.length > 0) {
          for (const bytes of pending.splice(0, BATCH)) {
            handleLine(bytes, errors, doneOffset);
            doneOffset += bytes.length;
          }
        } else if (readOffset < file.blob.size) {
          // oxlint-disable-next-line eslint/no-await-in-loop -- one piece at a time, within the slice
          await readPiece(file);
        } else {
          done = true;
          break;
        }
      }

      ms += performance.now() - started;
      return {
        done,
        progress: {
          bytes: behind()?.offset ?? doneOffset,
          lines: behind()?.line ?? lines.length,
          // The output has every record before `outputFrom`: up to where
          // that one starts, or all that's read once it has caught up.
          outputBytes: records[outputFrom]?.start ?? doneOffset,
          ms,
          // The stub reads the file again from its start after a resume.
          reparsedBytes: Math.min(doneOffset, resumed?.offset ?? 0),
        },
        stats: structuredClone(stats),
        errors,
        checkpoint: checkpoint(file),
      } satisfies ParseStep;
    },

    async page(request: PageRequest): Promise<Page> {
      openFile();
      const { of, from, count } = request;
      if (!Number.isInteger(from) || from < 0)
        throw new RangeError(`from must be 0 or more, not ${from}`);
      if (!Number.isInteger(count) || count < 1 || count > PAGE_MAX_LINES)
        throw new RangeError(`count must be 1 to ${PAGE_MAX_LINES}, not ${count}`);
      if (of === 'output' && overCap)
        return { of, from, lines: [], cut: [], total: 0, unavailable: 'over_memory_cap' };
      const total = of === 'input' ? lines.length : outputTotal();
      const page: Page = { of, from, lines: [], cut: [], total };
      let chars = 0;
      for (let index = from; index < Math.min(from + count, total); index += 1) {
        const whole = (of === 'input' ? lines[index] : outputAt(index)) ?? '';
        const line = whole.slice(0, PAGE_MAX_CHARS);
        if (page.lines.length > 0 && chars + line.length > PAGE_MAX_CHARS) break;
        if (line.length < whole.length) page.cut.push(index - from);
        chars += line.length;
        page.lines.push(line);
      }
      return page;
    },

    async close() {
      input = undefined;
      pending = [];
      carry = new Uint8Array(0);
      lines = [];
      records = [];
      resetOutput();
    },
  };
}
