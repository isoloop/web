// Output values are written as their source text from the input line, never
// re-serialised (maintainer, 2026-12-07, Q11): `1.50` stays `1.50`, `5e2`
// stays `5e2`, and an integer past 2^53 keeps every digit. So every engine,
// in any language, gives the same bytes. This finds that text.

const WHITESPACE = new Set([' ', '\t', '\n', '\r']);

function skipWhitespace(text: string, at: number): number {
  let i = at;
  while (i < text.length && WHITESPACE.has(text.charAt(i))) i += 1;
  return i;
}

/** The index just past the string that opens at `at`. */
function stringEnd(text: string, at: number): number {
  let i = at + 1;
  while (i < text.length) {
    const c = text.charAt(i);
    if (c === '\\') i += 2;
    else if (c === '"') return i + 1;
    else i += 1;
  }
  return i;
}

/** The index just past the JSON value that starts at `at`. */
function valueEnd(text: string, at: number): number {
  const first = text.charAt(at);
  if (first === '"') return stringEnd(text, at);
  if (first === '{' || first === '[') {
    let depth = 0;
    let i = at;
    while (i < text.length) {
      const c = text.charAt(i);
      if (c === '"') {
        i = stringEnd(text, i);
        continue;
      }
      if (c === '{' || c === '[') depth += 1;
      else if (c === '}' || c === ']') {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
      i += 1;
    }
    return i;
  }
  let i = at;
  while (i < text.length && !',}] \t\n\r'.includes(text.charAt(i))) i += 1;
  return i;
}

/** Calls `visit` with each member's key, unescaped, and its value's span, in the order written, for the object that opens at `at`. */
function eachMember(
  text: string,
  at: number,
  visit: (key: string, start: number, end: number) => void,
): void {
  let i = at + 1;
  for (;;) {
    i = skipWhitespace(text, i);
    if (i >= text.length || text.charAt(i) === '}') return;
    const keyEnd = stringEnd(text, i);
    const raw = text.slice(i + 1, keyEnd - 1);
    const name = raw.includes('\\') ? String(JSON.parse(text.slice(i, keyEnd))) : raw;
    i = skipWhitespace(text, keyEnd) + 1; // past the ':'
    const start = skipWhitespace(text, i);
    const end = valueEnd(text, start);
    visit(name, start, end);
    i = skipWhitespace(text, end);
    if (text.charAt(i) === ',') i += 1;
  }
}

/** The span of the member `key`'s value in the object that opens at `at`; the last one wins, as in `JSON.parse`. */
function memberSpan(text: string, at: number, key: string): [number, number] | undefined {
  let found: [number, number] | undefined;
  eachMember(text, at, (name, start, end) => {
    if (name === key) found = [start, end];
  });
  return found;
}

/**
 * The top-level keys of a line that `JSON.parse` reads as an object, unescaped,
 * each once, in the order they are first written. `Object.keys` differs: it
 * lists integer-like keys such as `"7"` first. Stats keep keys in this order
 * when they reach their cap.
 */
export function keysInOrder(line: string): string[] {
  const keys = new Set<string>();
  eachMember(line, skipWhitespace(line, 0), (name) => keys.add(name));
  return [...keys];
}

/**
 * The source text of the value at a dotted path in a line that `JSON.parse`
 * reads as an object, or `undefined` when the path isn't there. Paths go
 * through objects only, as `readPath` does.
 */
export function sourceAt(line: string, path: string): string | undefined {
  let start = skipWhitespace(line, 0);
  let end = valueEnd(line, start);
  for (const part of path.split('.')) {
    if (line.charAt(start) !== '{') return undefined;
    const span = memberSpan(line, start, part);
    if (!span) return undefined;
    [start, end] = span;
  }
  return line.slice(start, end);
}
