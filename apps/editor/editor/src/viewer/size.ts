// A reply's size as the bus counts it (isoloop's `estimateSize`, which the
// bus doesn't export): a string is two bytes a character plus 4, a number 8,
// a boolean, `null` or `undefined` 1, an array 8 plus its length plus its
// items, and an object 8 plus its keys and values. The
// bus refuses a reply over the topic's 256 KiB (decision 11); the viewer
// keeps the largest it got, so the E2E can check it.

/** The bus's cap on a record or a reply: 256 KiB. */
export const MAX_RECORD_BYTES = 256 * 1024;

export function busSize(value: unknown): number {
  if (typeof value === 'string') return 2 * value.length + 4;
  if (typeof value === 'number' || typeof value === 'bigint') return 8;
  if (typeof value === 'boolean' || value === undefined || value === null) return 1;
  if (typeof value !== 'object') return 0;
  let size = 8;
  if (Array.isArray(value)) {
    size += value.length;
    for (const item of value) size += busSize(item);
    return size;
  }
  for (const [key, item] of Object.entries(value)) size += busSize(key) + busSize(item);
  return size;
}
