// The query plan (M9, decision 13): data, not code, shaped like ADR 0024's
// filter, map, groupBy and aggregate, so the editor's query moves onto
// `@isoloop/derive` when M15 Derived topics lands. The query box (A4) compiles
// its pipe syntax to this; engines run it. ADR 0024's `window` isn't here: the
// editor has no use for it yet.

import { sourceAt } from './source.ts';

/** A value a filter compares with. */
export type Scalar = string | number | boolean | null;

/**
 * Keeps a record whose value at `field` is `===` to `eq`: strict, so the
 * number 500 doesn't match the string `"500"`. Numbers compare by value as
 * doubles, so `500`, `500.0` and `5e2` all match 500, and strings after
 * unescaping. A missing field never matches: `eq: null` matches only an
 * explicit `null`.
 */
export interface FieldEquals {
  /** A dotted path into the record's objects, such as `http.status`. */
  field: string;
  eq: Scalar;
}

/** An aggregate over a group's records. Only `count` for now: the query box has nothing else. */
export interface Aggregate {
  fn: 'count';
}

/**
 * Stages run in this order; each is optional.
 *
 * - `filter`: records matching every condition.
 * - `map`: an object of the picked fields, keyed by the paths as written,
 *   missing ones left out.
 * - `groupBy` with `aggregate`: one line per group, with the group's values
 *   under the paths and each aggregate under its name. Groups come in the
 *   order their first record does in the file, never sorted. Values group
 *   by value, as filters compare them: numbers as doubles (`1` and `1.0` are
 *   one group, `1e400` and `1e999` are both Infinity, so one group), strings
 *   after unescaping. No filter matches Infinity, because a plan can't carry
 *   it. A missing value, an explicit `null`, an object and an array all
 *   group as `null`, written as the literal `null`. No matching record, no line.
 * - `aggregate` with no `groupBy`: always one line, as in SQL, so a count
 *   with nothing matched is `{"count":0}`, there from the first `parse`.
 *
 * Output values are the source text of the input line, not re-serialised
 * (`1.50`, `5e2` and integers past 2^53 stay as written); a group's values
 * are its first record's. `map` and `aggregate` don't go together. `{}`
 * outputs every record's line as it is.
 */
export interface QueryPlan {
  filter?: FieldEquals[];
  map?: string[];
  groupBy?: string[];
  aggregate?: Record<string, Aggregate>;
}

/** Whether a value is a dotted field path: non-empty parts joined by dots. */
export const isPath = (path: unknown): boolean =>
  typeof path === 'string' && path.split('.').every((part) => part.length > 0);

const isScalar = (value: unknown): value is Scalar =>
  value === null || ['string', 'number', 'boolean'].includes(typeof value);

/** Why a plan can't run, one sentence each; empty when it can. */
export function checkPlan(plan: QueryPlan): string[] {
  const problems: string[] = [];
  for (const condition of plan.filter ?? []) {
    if (!isPath(condition.field)) problems.push(`filter: "${condition.field}" isn't a field path`);
    if (!isScalar(condition.eq))
      problems.push(`filter: ${condition.field} compares with something that isn't a scalar`);
    // A plan travels as JSON, where Infinity and NaN would turn into null.
    else if (typeof condition.eq === 'number' && !Number.isFinite(condition.eq))
      problems.push(`filter: ${condition.field} compares with a number JSON can't carry`);
  }
  if (plan.map) {
    if (plan.map.length === 0) problems.push('map: no fields');
    for (const path of plan.map)
      if (!isPath(path)) problems.push(`map: "${path}" isn't a field path`);
    if (new Set(plan.map).size !== plan.map.length) problems.push('map: a field is picked twice');
  }
  if (plan.map && plan.aggregate) problems.push("map and aggregate don't go together");
  if (plan.groupBy && !plan.aggregate) problems.push('groupBy needs an aggregate');
  if (plan.groupBy) {
    if (plan.groupBy.length === 0) problems.push('groupBy: no fields');
    for (const path of plan.groupBy)
      if (!isPath(path)) problems.push(`groupBy: "${path}" isn't a field path`);
    if (new Set(plan.groupBy).size !== plan.groupBy.length)
      problems.push('groupBy: a field is named twice');
  }
  if (plan.aggregate) {
    const names = Object.keys(plan.aggregate);
    if (names.length === 0) problems.push('aggregate: none given');
    for (const name of names) {
      if (plan.aggregate[name]?.fn !== 'count') problems.push(`aggregate: ${name} isn't a count`);
      if (plan.groupBy?.includes(name)) problems.push(`aggregate: ${name} is also a groupBy field`);
    }
  }
  return problems;
}

/** Whether a parsed JSON value is an object: a record, as opposed to an error line. */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value at a dotted path, through plain objects only (not arrays). */
export function readPath(record: Record<string, unknown>, path: string): unknown {
  let value: unknown = record;
  for (const part of path.split('.')) {
    if (!isJsonObject(value) || !Object.hasOwn(value, part)) return undefined;
    value = value[part];
  }
  return value;
}

/** Whether a record passes the plan's filter. */
export function matches(record: Record<string, unknown>, plan: QueryPlan): boolean {
  return (plan.filter ?? []).every((condition) => {
    const value = readPath(record, condition.field);
    return value !== undefined && value === condition.eq;
  });
}

const field = (path: string, source: string): string => `${JSON.stringify(path)}:${source}`;

/** The `map` stage's output line for a record, from its line's source text. */
export function project(raw: string, fields: readonly string[]): string {
  const picked: string[] = [];
  for (const path of fields) {
    const source = sourceAt(raw, path);
    if (source !== undefined) picked.push(field(path, source));
  }
  return `{${picked.join(',')}}`;
}

/** A value's identity in a group: scalars by value, numbers as doubles (so Infinity isn't null), the rest null. */
function groupIdentity(value: unknown): string {
  if (typeof value === 'number') return `n${String(value)}`;
  if (typeof value === 'string') return `s${value}`;
  if (typeof value === 'boolean') return `b${String(value)}`;
  return 'null';
}

/** The group a record falls in, as a string that is equal exactly when the groups are. */
export function groupKey(record: Record<string, unknown>, groupBy: readonly string[]): string {
  return JSON.stringify(groupBy.map((path) => groupIdentity(readPath(record, path))));
}

/**
 * A group's output line: the first record's values at the groupBy paths, as
 * source text, then the count. With no `groupBy`, `first` may be missing.
 */
export function groupLine(
  first: { raw: string; value: Record<string, unknown> } | undefined,
  plan: QueryPlan,
  count: number,
): string {
  const parts: string[] = [];
  for (const path of plan.groupBy ?? []) {
    const value = first && readPath(first.value, path);
    const source =
      first && value !== null && isScalar(value) ? sourceAt(first.raw, path) : undefined;
    parts.push(field(path, source ?? 'null'));
  }
  for (const name of Object.keys(plan.aggregate ?? {})) parts.push(field(name, String(count)));
  return `{${parts.join(',')}}`;
}
