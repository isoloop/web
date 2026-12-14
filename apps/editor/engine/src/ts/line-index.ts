// The line index (decision 9): where each line of the file ends, in bytes, so
// a page of the input is read from the `File` itself and no line is kept in
// memory. Eight bytes a line: a 200 MB file of 200-byte lines takes about 8 MB.

/** Byte offsets of line ends, in a typed array that doubles as it fills. */
export class LineIndex {
  #ends: Float64Array;
  #length = 0;

  constructor(capacity = 1 << 16) {
    this.#ends = new Float64Array(Math.max(1, capacity));
  }

  /** Lines indexed so far. */
  get length(): number {
    return this.#length;
  }

  /** Adds the next line, which ends just before byte `end` (after its `\n`, or at the file's end). */
  push(end: number): void {
    if (end < this.#last()) throw new RangeError(`line end ${end} is before ${this.#last()}`);
    if (this.#length === this.#ends.length) {
      const grown = new Float64Array(this.#ends.length * 2);
      grown.set(this.#ends);
      this.#ends = grown;
    }
    this.#ends[this.#length] = end;
    this.#length += 1;
  }

  /** The byte where line `line` (0-based) starts. */
  start(line: number): number {
    this.#check(line);
    return line === 0 ? 0 : (this.#ends[line - 1] ?? 0);
  }

  /** The byte just past line `line`, its `\n` included. */
  end(line: number): number {
    this.#check(line);
    return this.#ends[line] ?? 0;
  }

  clear(): void {
    this.#length = 0;
  }

  #last(): number {
    return this.#length === 0 ? 0 : (this.#ends[this.#length - 1] ?? 0);
  }

  #check(line: number): void {
    if (!Number.isInteger(line) || line < 0 || line >= this.#length)
      throw new RangeError(`no line ${line}: ${this.#length} indexed`);
  }
}
