// The query box's compiler (M9 A4): the syntax tree to the engine's
// `QueryPlan`. Only a plan that passes the contract's `checkPlan` comes out.

import { checkPlan, isPath, type QueryPlan } from '../../../engine/src/contract/plan.ts';
import {
  fail,
  parseQuery,
  QueryFailure,
  type Name,
  type QueryError,
  type QueryNode,
} from './parse.ts';

export type { QueryError, QueryNode } from './parse.ts';

/** The result of compiling a query: a plan that can run, or the first thing wrong, with where. */
export type QueryResult = { ok: true; plan: QueryPlan } | { ok: false; error: QueryError };

/** The name of the count `| count` adds to each line. */
export const COUNT_NAME = 'count';

function checkNames(names: readonly Name[], what: string): string[] {
  const seen = new Set<string>();
  for (const name of names) {
    if (!isPath(name.text)) fail(name.start, name.end, `"${name.text}" isn't a field path`);
    if (seen.has(name.text)) fail(name.start, name.end, `${name.text} is already in ${what}`);
    seen.add(name.text);
  }
  return names.map((name) => name.text);
}

/** Turns a syntax tree into a plan, or throws a `QueryFailure`. */
export function compileNode(node: QueryNode): QueryPlan {
  const plan: QueryPlan = {};
  if (node.filters.length > 0) {
    plan.filter = node.filters.map((f) => {
      if (!isPath(f.path.text))
        return fail(f.path.start, f.path.end, `"${f.path.text}" isn't a field path`);
      return { field: f.path.text, eq: f.value };
    });
  }
  const [stage, extra] = node.stages;
  if (extra) fail(extra.start, extra.end, 'only one | stage is allowed');
  if (stage?.kind === 'fields') plan.map = checkNames(stage.names, 'this list');
  if (stage?.kind === 'count') {
    plan.aggregate = { [COUNT_NAME]: { fn: 'count' } };
    if (stage.names.length > 0) {
      plan.groupBy = checkNames(stage.names, 'this list');
      const clash = stage.names.find((name) => name.text === COUNT_NAME);
      if (clash)
        fail(clash.start, clash.end, `${COUNT_NAME} is the name of the count: pick another field`);
    }
  }
  // The backstop: whatever the checks above missed, the contract's rules decide.
  const [problem] = checkPlan(plan);
  if (problem !== undefined) fail(0, 0, problem);
  return plan;
}

/**
 * Compiles the text of the query box to a `QueryPlan`.
 *
 * The syntax ([`parseQuery`](./parse.ts) has the grammar), with the rules the
 * plan leaves open:
 *
 * - An empty or blank query is `{}`: every record, as it is.
 * - Filters come first, then at most one stage. `| count by a, b` is
 *   `groupBy` with a `count` aggregate; a bare `| count` is a count with no
 *   `groupBy`; `| fields a, b` is `map`. `count` and `fields` don't go
 *   together, which is the contract's rule, so a second stage is an error
 *   and so is a repeated `| fields`.
 * - A field is named once per list; `count` can't be a `groupBy` field, as it
 *   names the count. The same field may appear in several filters.
 * - Field names are unquoted. A name with a space, a comma, an equals sign,
 *   a pipe or a quote in it can't be typed; engines read names as dotted
 *   paths anyway.
 * - Literals (decision 40): a bare number in JSON's grammar is a number
 *   (`500`, `-1.5`, `5e2`; `+5`, `.5` and `007` are strings), `true`, `false`
 *   and `null` are themselves, a double-quoted literal is a JSON string
 *   (`status="500"`), and any other bare word is a string, except one that
 *   starts with `'` or holds `,`: that is an error that suggests the quoted
 *   form (`quote it: "1,b=2"`). A number too big for a double (`1e400`) is
 *   an error, as JSON can't carry Infinity.
 * - Errors are the first problem found: a start and an exclusive end in the
 *   text's UTF-16 offsets. Something missing at the end of the text has
 *   `start === end === text.length`; a problem with the plan as a whole
 *   (the contract's `checkPlan` backstop) is at 0, 0.
 */
export function compileQuery(text: string): QueryResult {
  try {
    return { ok: true, plan: compileNode(parseQuery(text)) };
  } catch (e) {
    if (e instanceof QueryFailure) return { ok: false, error: e.error };
    throw e;
  }
}
