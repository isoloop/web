import { describe, expect, it } from 'vitest';
import { drawChart } from './canvas-chart';

const textWidth = (text: string, one: number): number =>
  text.length * 7 - (text.split('1').length - 1) * (7 - one);

/**
 * Records the calls a 2D context gets, and where each text starts. Text is 7px
 * a character, and a 1 is `one` px, as in a font whose digits differ in width.
 */
function recorder(one = 7) {
  const calls: string[] = [];
  const texts: { text: string; x: number }[] = [];
  const rects: { x: number; width: number }[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, k) =>
        typeof k === 'string'
          ? (...a: unknown[]) => {
              calls.push(`${k}(${a.length})`);
              if (k === 'fillText') texts.push({ text: String(a[0]), x: Number(a[1]) });
              if (k === 'fillRect') rects.push({ x: Number(a[0]), width: Number(a[2]) });
              return k === 'measureText' ? { width: textWidth(String(a[0]), one) } : undefined;
            }
          : undefined,
      set: () => true,
    },
  );
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the proxy answers every method a 2D context has
  return { ctx: ctx as CanvasRenderingContext2D, calls, texts, rects };
}

/** Each series label drawn and where it starts, for series that share `values`. */
function labels(
  title: string,
  width: number,
  names: string[],
  values: number[],
  one?: number,
): string[] {
  const { ctx, texts } = recorder(one);
  const points = values.map((v, t) => [t, v] as const);
  const series = names.map((label) => ({ label, color: '#000', points }));
  drawChart(ctx, width, 120, series, { title });
  return texts
    .filter((t) => names.some((n) => t.text.startsWith(`${n} `)))
    .map((t) => `${t.text} at ${t.x}`);
}

/** Where the higher axis value starts, and where each bar ends. */
function volume(hi: number) {
  const { ctx, texts, rects } = recorder();
  const points = [
    [0, 1],
    [1, hi],
  ] as const;
  const options = { title: 'Volume', bars: true };
  drawChart(ctx, 400, 120, [{ label: 'v', color: '#000', points }], options);
  const value = texts.find((t) => t.text === hi.toFixed(2));
  return { value: value?.x, bars: rects.map((r) => r.x + r.width) };
}

describe('drawChart', () => {
  it('says it is waiting with no points', () => {
    const { ctx, calls } = recorder();
    drawChart(ctx, 300, 120, [], { title: 'Price' });
    expect(calls.filter((c) => c.startsWith('fillText'))).toHaveLength(2);
  });

  it('draws a line per series and bars for the first series', () => {
    const { ctx, calls } = recorder();
    const points = [
      [0, 1],
      [1, 2],
      [2, 1.5],
    ] as const;
    drawChart(
      ctx,
      300,
      120,
      [
        { label: 'a', color: '#000', points },
        { label: 'b', color: '#111', points },
      ],
      { title: 'Price' },
    );
    expect(calls.filter((c) => c === 'stroke(0)')).toHaveLength(2);
    const bars = recorder();
    drawChart(bars.ctx, 300, 120, [{ label: 'v', color: '#000', points }], {
      title: 'Volume',
      bars: true,
    });
    expect(bars.calls.filter((c) => c === 'fillRect(4)')).toHaveLength(3);
  });

  it('starts the series labels after the title, however long it is', () => {
    // A short title leaves the first label where it is. 'a 2.00' is 42px wide, and
    // the next label starts 12px after it.
    expect(labels('BTC-USD price', 400, ['a', 'b'], [1, 2])).toEqual([
      'a 2.00 at 128',
      'b 2.00 at 182',
    ]);
    // 28 characters end at 8 + 196 = 204; the labels start 12px later.
    expect(labels('BTC-USD cross-market spread!', 400, ['a', 'b'], [1, 2])).toEqual([
      'a 2.00 at 216',
      'b 2.00 at 270',
    ]);
  });

  it('leaves out a series label that does not fit whole', () => {
    const names = ['coinbase', 'bitstamp', 'okx'];
    // Two labels of 91px end at 128 + 91 + 12 + 91 = 322, 4px from the edge.
    expect(labels('Price', 326, names, [1, 2])).toEqual([
      'coinbase 2.00 at 128',
      'bitstamp 2.00 at 231',
    ]);
    // One pixel less, and the shorter okx takes its place.
    expect(labels('Price', 325, names, [1, 2])).toEqual([
      'coinbase 2.00 at 128',
      'okx 2.00 at 231',
    ]);
    expect(labels('Price', 180, names, [1, 2])).toEqual([]);
  });

  it('keeps the series labels in place when a value gains a digit', () => {
    const names = ['a', 'b'];
    expect(labels('Price', 400, names, [5, 10, 9])).toEqual(['a 9.00 at 128', 'b 9.00 at 189']);
    expect(labels('Price', 400, names, [5, 9, 10])).toEqual(['a 10.00 at 128', 'b 10.00 at 189']);
    // b would fit here with 9.00, but not with the 10.00 on the axis.
    expect(labels('Price', 238, names, [5, 10, 9])).toEqual(['a 9.00 at 128']);
  });

  it('keeps room for a value that is wider than the longer ones on the axis', () => {
    // With a 1 of 3px, 'a 100.00' is 14 + 38 = 52px wide, and 111.11 on the axis is 22px.
    const names = ['a', 'b'];
    const values = [1, 111.11, 100];
    expect(labels('Price', 248, names, values, 3)).toEqual(['a 100.00 at 128', 'b 100.00 at 192']);
    expect(labels('Price', 247, names, values, 3)).toEqual(['a 100.00 at 128']);
  });

  it('makes room for the axis values, however long they are', () => {
    // '2.00' fits in the usual 64px, which start at 336. The last bar ends there.
    expect(volume(2)).toEqual({ value: 340, bars: [171, 336] });
    // '1234567.00' is 70px wide: 4px on each side of it make 78.
    expect(volume(1_234_567)).toEqual({ value: 326, bars: [164, 322] });
  });
});
