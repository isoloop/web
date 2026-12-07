// What any engine must output, worked out the plainest way: the whole file
// decoded at once and split. It writes expected.json (write-expected.ts) and
// gives the suite the input lines to compare pages with. Engines don't use it.

import type { ParseError, ParseStats } from '../engine.ts';
import { groupKey, groupLine, isJsonObject, matches, project, type QueryPlan } from '../plan.ts';

type JsonObject = Record<string, unknown>;

/** The file's lines as the contract defines them. */
export function splitLines(bytes: Uint8Array): string[] {
  let text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  if (text.startsWith('﻿')) text = text.slice(1);
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
}

export interface Parsed {
  lines: string[];
  records: { raw: string; value: JsonObject }[];
  errors: ParseError[];
  stats: ParseStats;
}

const bump = (counts: Record<string, number>, key: string): void => {
  counts[key] = (counts[key] ?? 0) + 1;
};

export function parseAll(bytes: Uint8Array): Parsed {
  const lines = splitLines(bytes);
  const parsed: Parsed = {
    lines,
    records: [],
    errors: [],
    stats: {
      records: 0,
      errors: 0,
      blank: 0,
      byLevel: {},
      byService: {},
      fields: {},
      nonScalarFields: {},
    },
  };
  const { stats } = parsed;
  lines.forEach((raw, index) => {
    if (raw.trim() === '') {
      stats.blank += 1;
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      stats.errors += 1;
      parsed.errors.push({ line: index + 1, reason: 'invalid_json' });
      return;
    }
    if (!isJsonObject(value)) {
      stats.errors += 1;
      parsed.errors.push({ line: index + 1, reason: 'not_an_object' });
      return;
    }
    const record = value;
    parsed.records.push({ raw, value: record });
    stats.records += 1;
    if (typeof record['level'] === 'string') bump(stats.byLevel, record['level']);
    if (typeof record['service'] === 'string') bump(stats.byService, record['service']);
    for (const [key, field] of Object.entries(record)) {
      bump(stats.fields, key);
      if (typeof field === 'object' && field !== null) bump(stats.nonScalarFields, key);
    }
  });
  return parsed;
}

export function output(parsed: Parsed, plan: QueryPlan): string[] {
  const kept = parsed.records.filter((record) => matches(record.value, plan));
  if (plan.aggregate) {
    const groups = new Map<string, { first: Parsed['records'][number]; count: number }>();
    for (const record of kept) {
      const key = groupKey(record.value, plan.groupBy ?? []);
      const group = groups.get(key);
      if (group) group.count += 1;
      else groups.set(key, { first: record, count: 1 });
    }
    // With no groupBy, one line even when nothing matched, as in SQL.
    if (!plan.groupBy) return [groupLine(kept[0], plan, kept.length)];
    return [...groups.values()].map((group) => groupLine(group.first, plan, group.count));
  }
  const fields = plan.map;
  return kept.map((record) => (fields ? project(record.raw, fields) : record.raw));
}
