// The query plan (M9, decision 13): data, not code, shaped like ADR 0024's
// filter, map, groupBy and aggregate, so the editor's query moves onto
// `@isoloop/derive` when M15 Derived topics lands. The query box (A4) compiles
// its pipe syntax to this; engines run it. ADR 0024's `window` isn't here: the
// editor has no use for it yet.

/** A value a filter compares with. */
export type Scalar = string | number | boolean | null;

/** Keeps a record whose value at `field` is `===` to `eq`. A missing field never matches. */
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
 * - `groupBy` with `aggregate`: one line per distinct value of the paths, a
 *   missing one counting as `null`, with the group's values under the paths
 *   and each aggregate under its name, in the order each group's first
 *   record comes. `aggregate` alone is one group. No record, no line.
 *
 * `map` and `aggregate` don't go together. `{}` outputs every record.
 */
export interface QueryPlan {
  filter?: FieldEquals[];
  map?: string[];
  groupBy?: string[];
  aggregate?: Record<string, Aggregate>;
}

const isPath = (path: unknown): boolean =>
  typeof path === 'string' && path.split('.').every((part) => part.length > 0);

const isScalar = (value: unknown): value is Scalar =>
  value === null || ['string', 'number', 'boolean'].includes(typeof value);

/** Why a plan can't run, one sentence each; empty when it can. */
export function checkPlan(plan: QueryPlan): string[] {
  const problems: string[] = [];
  for (const condition of plan.filter ?? []) {
    if (!isPath(condition.field)) problems.push(`filter: "${condition.field}" isn't a field path`);
    if (!isScalar(condition.eq) || Number.isNaN(condition.eq))
      problems.push(`filter: ${condition.field} compares with something that isn't a scalar`);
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

/** The `map` stage's output line for a record. */
export function project(record: Record<string, unknown>, fields: readonly string[]): string {
  const picked: Record<string, unknown> = {};
  for (const path of fields) {
    const value = readPath(record, path);
    if (value !== undefined) picked[path] = value;
  }
  return JSON.stringify(picked);
}

/** The group a record falls in, as a string that is equal exactly when the groups are. */
export function groupKey(record: Record<string, unknown>, groupBy: readonly string[]): string {
  return JSON.stringify(groupBy.map((path) => readPath(record, path) ?? null));
}

/** A group's output line, from the first record in it and its count. */
export function groupLine(first: Record<string, unknown>, plan: QueryPlan, count: number): string {
  const line: Record<string, unknown> = {};
  for (const path of plan.groupBy ?? []) line[path] = readPath(first, path) ?? null;
  for (const name of Object.keys(plan.aggregate ?? {})) line[name] = count;
  return JSON.stringify(line);
}
