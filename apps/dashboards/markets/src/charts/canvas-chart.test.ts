import { describe, expect, it } from 'vitest';
import { drawChart } from './canvas-chart';

/** Records the calls a 2D context gets, and where each text starts. Text is 7px a character. */
function recorder() {
  const calls: string[] = [];
  const texts: { text: string; x: number }[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, k) =>
        typeof k === 'string'
          ? (...a: unknown[]) => {
              calls.push(`${k}(${a.length})`);
              if (k === 'fillText') texts.push({ text: String(a[0]), x: Number(a[1]) });
              return k === 'measureText' ? { width: String(a[0]).length * 7 } : undefined;
            }
          : undefined,
      set: () => true,
    },
  );
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the proxy answers every method a 2D context has
  return { ctx: ctx as CanvasRenderingContext2D, calls, texts };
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
    const points = [
      [0, 1],
      [1, 2],
    ] as const;
    const labelsAt = (title: string): number[] => {
      const { ctx, texts } = recorder();
      const series = ['a', 'b'].map((label) => ({ label, color: '#000', points }));
      drawChart(ctx, 400, 120, series, { title });
      return texts.filter((t) => /^[ab] /.test(t.text)).map((t) => t.x);
    };
    // A short title leaves the labels where they are.
    expect(labelsAt('BTC-USD price')).toEqual([128, 258]);
    // 28 characters end at 8 + 196 = 204; the labels start 12px later.
    expect(labelsAt('BTC-USD cross-market spread!')).toEqual([216, 346]);
  });
});
