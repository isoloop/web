import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { SIZE, VIEW_SIZES } from './size';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test("styles.css reserves each size's height in its slot", () => {
  const rules = css.matchAll(
    /\.creator-slot\[data-cols='(\d+)'\] \.creator-slot-body \{\s*min-height: (\d+)px;\s*\}/g,
  );
  const reserved = Array.from(rules, ([, cols, px]) => [Number(cols), Number(px)]);
  // One rule per size: the slot carries the size as its number of columns.
  expect(reserved).toEqual(VIEW_SIZES.map((s) => [SIZE[s].columns, SIZE[s].height]));
});
