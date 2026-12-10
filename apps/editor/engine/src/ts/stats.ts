// Parse stats with the cap of decision 72: each map keeps its first 256
// distinct keys of at most 64 UTF-16 code units, in file order and within a
// line in the order the keys are written; every other count goes to `other`.
//
// Counting goes through `Object.keys`, which lists integer-like keys first.
// The order written only decides which keys are kept on the one record that
// takes a map past its cap, so the line's keys are read in order
// (`keysInOrder`) for that record alone, not for every line.

import { STATS_MAX_KEY_LENGTH, STATS_MAX_KEYS, type ParseStats } from '../contract/engine.ts';
import { keysInOrder } from '../contract/source.ts';

type CappedMap = 'byLevel' | 'byService' | 'fields';

const fits = (key: string): boolean => key.length <= STATS_MAX_KEY_LENGTH;

/** One capped map: counts by key while it has room, the rest in `other`. */
class Counts {
  readonly #counts = new Map<string, number>();
  other = 0;

  constructor(from?: Record<string, number>, other = 0) {
    for (const [key, count] of Object.entries(from ?? {})) this.#counts.set(key, count);
    this.other = other;
  }

  get room(): number {
    return STATS_MAX_KEYS - this.#counts.size;
  }

  has(key: string): boolean {
    return this.#counts.has(key);
  }

  add(key: string): void {
    const count = this.#counts.get(key);
    if (count !== undefined) this.#counts.set(key, count + 1);
    else if (this.#counts.size < STATS_MAX_KEYS && fits(key)) this.#counts.set(key, 1);
    else this.other += 1;
  }

  /** As a plain object; `Object.fromEntries` makes `"__proto__"` an own key like any other. */
  toObject(): Record<string, number> {
    return Object.fromEntries(this.#counts);
  }
}

/** The stats of a parse, counted a record at a time. */
export class StatsCounter {
  records: number;
  errors: number;
  blank: number;
  readonly #maps: Record<CappedMap, Counts>;

  constructor(from?: ParseStats) {
    this.records = from?.records ?? 0;
    this.errors = from?.errors ?? 0;
    this.blank = from?.blank ?? 0;
    this.#maps = {
      byLevel: new Counts(from?.byLevel, from?.other.byLevel),
      byService: new Counts(from?.byService, from?.other.byService),
      fields: new Counts(from?.fields, from?.other.fields),
    };
  }

  /** Counts a record: `text` is its line, `value` what `JSON.parse` made of it. */
  addRecord(text: string, value: Record<string, unknown>): void {
    this.records += 1;
    const level = value['level'];
    if (typeof level === 'string') this.#maps.byLevel.add(level);
    const service = value['service'];
    if (typeof service === 'string') this.#maps.byService.add(service);

    const fields = this.#maps.fields;
    let keys = Object.keys(value);
    let fresh = 0;
    for (const key of keys) if (!fields.has(key) && fits(key)) fresh += 1;
    // More new keys than room: which are kept depends on the order written.
    if (fresh > fields.room && fields.room > 0) keys = keysInOrder(text);
    for (const key of keys) fields.add(key);
  }

  toStats(): ParseStats {
    return {
      records: this.records,
      errors: this.errors,
      blank: this.blank,
      byLevel: this.#maps.byLevel.toObject(),
      byService: this.#maps.byService.toObject(),
      fields: this.#maps.fields.toObject(),
      other: {
        byLevel: this.#maps.byLevel.other,
        byService: this.#maps.byService.other,
        fields: this.#maps.fields.other,
      },
    };
  }
}
