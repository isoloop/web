// The query box's parser (M9 A4, decisions 4 and 40): text to a syntax tree
// whose every piece carries its character offsets. It never evaluates
// anything: no eval, no `new Function`, so the page's CSP stays strict.

import type { Scalar } from '../../../engine/src/contract/plan.ts';

/** A stretch of the text, in UTF-16 offsets; `end` is exclusive. */
export interface Span {
  start: number;
  end: number;
}

/**
 * Why a query can't run, and where, so the UI can underline it. `end` is
 * past `start`, except for something missing at the end of the text, where
 * both are the text's length.
 */
export interface QueryError extends Span {
  message: string;
}

/** A field path as written, with where it was written. */
export interface Name extends Span {
  text: string;
}

export interface FilterNode {
  path: Name;
  value: Scalar;
  /** The value as written, quotes included. */
  valueSpan: Span;
}

export interface StageNode extends Span {
  kind: 'count' | 'fields';
  /** The `by` list of `count by`, or the list of `fields`; empty for a bare `count`. */
  names: Name[];
}

export interface QueryNode {
  filters: FilterNode[];
  stages: StageNode[];
}

/** An error in flight: thrown inside the parser and the compiler, returned from their entry points. */
export class QueryFailure extends Error {
  readonly error: QueryError;
  constructor(error: QueryError) {
    super(error.message);
    this.error = error;
  }
}

export const fail = (start: number, end: number, message: string): never => {
  throw new QueryFailure({ start, end, message });
};

/**
 * The UTF-16 units of the character that starts `text`, 0 for none: the whole
 * grapheme, or the code point where there's no `Intl.Segmenter` (Firefox before
 * 125). TypeScript's lib says it's always there, so it's read as optional.
 */
function characterLength(text: string): number {
  const { Segmenter } = Intl as { Segmenter?: typeof Intl.Segmenter };
  if (Segmenter === undefined) {
    const code = text.codePointAt(0);
    return code === undefined ? 0 : code > 0xffff ? 2 : 1;
  }
  const [first] = new Segmenter().segment(text);
  return first?.segment.length ?? 0;
}

const isSpace = (c: string | undefined): boolean =>
  c === ' ' || c === '\t' || c === '\n' || c === '\r';

// What ends a field name or a keyword: space and every piece of syntax.
const endsName = (c: string | undefined): boolean =>
  c === undefined || isSpace(c) || c === '|' || c === '"' || c === ',' || c === '=';
// What ends a bare value: only space, `|` and a quote. A bare value may hold `=`; one that holds
// `,` or starts with `'` is refused, with the quoted form suggested (decision 63).
const endsValue = (c: string | undefined): boolean =>
  c === undefined || isSpace(c) || c === '|' || c === '"';

// A JSON number, as bare numbers are written: `500`, `-1.5`, `5e2`. Not `+5`, `.5`, `5.` or `007`.
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** The literal typing of decision 40, for a bare word. */
function bareLiteral(word: string, span: Span): Scalar {
  if (word === 'true') return true;
  if (word === 'false') return false;
  if (word === 'null') return null;
  if (NUMBER.test(word)) {
    const n = Number(word);
    // A plan travels as JSON on the bus, where Infinity would turn into null.
    if (!Number.isFinite(n)) fail(span.start, span.end, 'this number is out of range');
    return n;
  }
  return word;
}

/**
 * Parses the pipe syntax. The grammar, whitespace being any run of spaces,
 * tabs and newlines:
 *
 * ```
 * query  = filter* ( "|" stage )*
 * filter = path "=" value                 (no space around "=")
 * stage  = "count" [ "by" list ] | "fields" list
 * list   = path ( "," path )*             (space around commas is fine)
 * value  = bare word | "double-quoted JSON string"
 * ```
 *
 * A path is a bare word without space, `|`, `"`, `,` or `=`; field names
 * can't be quoted. A bare value ends at space, `|` or a quote, so it may hold
 * `=`. A bare value with a `,` or a leading `'` is refused: quote it.
 * Stages are checked by the compiler, not here.
 */
export function parseQuery(text: string): QueryNode {
  let i = 0;
  const skipSpace = (): void => {
    while (isSpace(text[i])) i += 1;
  };
  const readWhile = (ends: (c: string | undefined) => boolean): string => {
    const from = i;
    while (!ends(text[i])) i += 1;
    return text.slice(from, i);
  };
  /**
   * A zero-width mark at the end of the text, else the character at `i`: all of
   * it, as an emoji takes two or more UTF-16 units.
   */
  const here = (message: string): never => fail(i, i + characterLength(text.slice(i)), message);

  function parseFilter(): FilterNode {
    const start = i;
    const written = readWhile(endsName);
    const path: Name = { text: written, start, end: i };
    if (written === '') return here('expected a field name');
    if (text[i] !== '=') {
      return fail(start, i, `"${written}" isn’t a filter: write field=value`);
    }
    i += 1;
    const valueStart = i;
    if (text[i] === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (j >= text.length) return fail(valueStart, text.length, 'this string never ends');
      const raw = text.slice(valueStart, j + 1);
      const value: unknown = (() => {
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return undefined;
        }
      })();
      if (typeof value !== 'string')
        return fail(valueStart, j + 1, 'this string isn’t valid JSON: check its escapes');
      i = j + 1;
      if (!(i >= text.length || isSpace(text[i]) || text[i] === '|'))
        return here('expected a space or | after the string');
      return { path, value, valueSpan: { start: valueStart, end: i } };
    }
    const word = readWhile(endsValue);
    if (word === '') return here(`expected a value after ${path.text}=`);
    if (text[i] === '"') return here('a quote can start a value, not sit inside one');
    const valueSpan = { start: valueStart, end: i };
    if (word.startsWith("'") || word.includes(','))
      return fail(valueStart, i, `quote it: ${JSON.stringify(word)}`);
    return { path, value: bareLiteral(word, valueSpan), valueSpan };
  }

  function parseList(): Name[] {
    const names: Name[] = [];
    for (;;) {
      skipSpace();
      const start = i;
      const name = readWhile(endsName);
      if (name === '') return here('expected a field name');
      names.push({ text: name, start, end: i });
      skipSpace();
      if (text[i] === ',') {
        i += 1;
        continue;
      }
      if (i < text.length && text[i] !== '|') {
        const from = i;
        const stray = readWhile(endsName);
        return fail(from, stray === '' ? from + 1 : i, 'separate fields with commas');
      }
      return names;
    }
  }

  function parseStage(): StageNode {
    const pipe = i;
    i += 1;
    skipSpace();
    const start = i;
    const word = readWhile(endsName);
    if (word === '') return fail(pipe, pipe + 1, 'expected count or fields after |');
    if (word === 'fields') {
      const names = parseList();
      return { kind: 'fields', names, start: pipe, end: names[names.length - 1]!.end };
    }
    if (word !== 'count') return fail(start, i, `unknown stage "${word}": use count or fields`);
    skipSpace();
    if (i >= text.length || text[i] === '|')
      return { kind: 'count', names: [], start: pipe, end: start + 5 };
    const from = i;
    const by = readWhile(endsName);
    if (by !== 'by') return fail(from, by === '' ? from + 1 : i, 'expected "by" after count');
    const names = parseList();
    return { kind: 'count', names, start: pipe, end: names[names.length - 1]!.end };
  }

  const filters: FilterNode[] = [];
  const stages: StageNode[] = [];
  skipSpace();
  while (i < text.length && text[i] !== '|') {
    filters.push(parseFilter());
    skipSpace();
  }
  while (i < text.length) {
    stages.push(parseStage());
    skipSpace();
  }
  return { filters, stages };
}
