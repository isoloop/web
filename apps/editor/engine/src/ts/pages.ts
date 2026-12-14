// Pages of lines under the contract's size cap: at most `count` lines and
// PAGE_MAX_CHARS characters, at least one line when one is there, and a line
// longer than the cap cut to it when it's the page's first.

import { PAGE_MAX_CHARS } from '../contract/engine.ts';

export interface Lines {
  lines: string[];
  cut: number[];
}

/** A page from lines held as strings. */
export function pageOfStrings(
  from: number,
  count: number,
  total: number,
  lineAt: (index: number) => string,
): Lines {
  const page: Lines = { lines: [], cut: [] };
  let chars = 0;
  for (let index = from; index < Math.min(from + count, total); index += 1) {
    const whole = lineAt(index);
    const line = whole.slice(0, PAGE_MAX_CHARS);
    if (page.lines.length > 0 && chars + line.length > PAGE_MAX_CHARS) break;
    if (line.length < whole.length) page.cut.push(index - from);
    chars += line.length;
    page.lines.push(line);
  }
  return page;
}

/**
 * Most bytes read at once for a page. A UTF-16 code unit takes at most three
 * bytes of UTF-8, so a line longer than this, `\r\n` and a byte-order mark
 * included, has more than PAGE_MAX_CHARS characters: it can only be a page's
 * first line, cut, and this many bytes decode to more than the cut keeps.
 */
export const PAGE_READ_BYTES = 3 * PAGE_MAX_CHARS + 8;

/** Lines held as bytes: a file, or the output in OPFS. */
export interface ByteLines {
  /** Bytes `start` to `end` of the source. */
  read(start: number, end: number): Promise<Uint8Array>;
  /** Where line `index` starts. */
  start(index: number): number;
  /** Just past line `index`, its `\n` included. */
  end(index: number): number;
  /** A line's text from its bytes, which end with its `\n` when it has one, or are cut short for a line longer than a read. */
  decode(bytes: Uint8Array, index: number): string;
}

/** A page from lines held as bytes, read in pieces of at most {@link PAGE_READ_BYTES}. */
export async function pageOfBytes(
  source: ByteLines,
  from: number,
  count: number,
  total: number,
): Promise<Lines> {
  const page: Lines = { lines: [], cut: [] };
  const last = Math.min(from + count, total);
  let chars = 0;
  let index = from;
  while (index < last) {
    const chunkStart = source.start(index);
    const chunkEnd = Math.min(source.end(last - 1), chunkStart + PAGE_READ_BYTES);
    // One read per chunk: the loop below waits on it before going on.
    // oxlint-disable-next-line eslint/no-await-in-loop
    const bytes = await source.read(chunkStart, chunkEnd);
    for (; index < last; index += 1) {
      const start = source.start(index) - chunkStart;
      const end = source.end(index) - chunkStart;
      if (end > bytes.length) {
        // Not all here: read again from it, unless it's the first in this read.
        if (start > 0) break;
        // Longer than a page may be, so it can only come first, cut.
        if (page.lines.length > 0) return page;
        page.lines.push(source.decode(bytes, index).slice(0, PAGE_MAX_CHARS));
        page.cut.push(0);
        return page;
      }
      const whole = source.decode(bytes.subarray(start, end), index);
      const line = whole.slice(0, PAGE_MAX_CHARS);
      if (page.lines.length > 0 && chars + line.length > PAGE_MAX_CHARS) return page;
      if (line.length < whole.length) page.cut.push(index - from);
      chars += line.length;
      page.lines.push(line);
    }
  }
  return page;
}
