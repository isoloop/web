// Small chart drawing on a 2D context: the same code runs on an
// OffscreenCanvas in a chart isolate and on a <canvas> in the native build.
import type { Ctx2D } from '../env/canvas';

export interface Series {
  label: string;
  color: string;
  /** [time ms, value], oldest first. */
  points: readonly (readonly [number, number])[];
}

export interface ChartOptions {
  title: string;
  format?: (v: number) => string;
  /** Draw bars instead of lines (the first series only). */
  bars?: boolean;
  /** A horizontal line, e.g. zero for a spread. */
  baseline?: number;
}

/** `right` is the least room for the axis values; a wider value gets more. */
const PAD = { top: 22, right: 64, bottom: 18, left: 8 };
/** The space on each side of the axis values. */
const AXIS_GAP = 4;
/** Where the series labels start, unless the title needs more room. */
const LABELS_X = PAD.left + 120;
/** The least space between the title and the first series label, and between two labels. */
const LABELS_GAP = 12;
export const COLORS = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1'];

export function drawChart(
  ctx: Ctx2D,
  width: number,
  height: number,
  series: readonly Series[],
  o: ChartOptions,
): void {
  const fmt = o.format ?? ((v: number) => v.toFixed(2));
  ctx.clearRect(0, 0, width, height);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = '#ddd';
  ctx.textBaseline = 'top';
  ctx.fillText(o.title, PAD.left, 4);

  const all = series.flatMap((s) => s.points);
  if (all.length === 0) {
    ctx.fillStyle = '#888';
    ctx.fillText('waiting for data…', PAD.left, height / 2);
    return;
  }
  let t0 = Number.POSITIVE_INFINITY;
  let t1 = Number.NEGATIVE_INFINITY;
  let lo = o.baseline ?? Number.POSITIVE_INFINITY;
  let hi = o.baseline ?? Number.NEGATIVE_INFINITY;
  for (const [t, v] of all) {
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (o.bars) lo = Math.min(lo, 0);
  if (hi === lo) {
    hi += 1;
    lo -= 1;
  }
  const axisWidth = Math.max(ctx.measureText(fmt(hi)).width, ctx.measureText(fmt(lo)).width);
  const plotRight = width - Math.max(PAD.right, Math.ceil(axisWidth) + 2 * AXIS_GAP);
  const w = plotRight - PAD.left;
  const h = height - PAD.top - PAD.bottom;
  const x = (t: number): number => PAD.left + (t1 === t0 ? w : ((t - t0) / (t1 - t0)) * w);
  const y = (v: number): number => PAD.top + h - ((v - lo) / (hi - lo)) * h;

  // Axis labels: high, low, and the baseline.
  ctx.fillStyle = '#888';
  ctx.textBaseline = 'middle';
  ctx.fillText(fmt(hi), plotRight + AXIS_GAP, y(hi));
  ctx.fillText(fmt(lo), plotRight + AXIS_GAP, y(lo));
  if (o.baseline !== undefined) {
    ctx.strokeStyle = '#555';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(PAD.left, y(o.baseline));
    ctx.lineTo(PAD.left + w, y(o.baseline));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (o.bars) {
    const s = series[0];
    if (!s) return;
    const bw = Math.max(1, w / Math.max(1, s.points.length) - 1);
    ctx.fillStyle = s.color;
    // The first and last bars end at the plot's edges, clear of the axis values.
    const left = (t: number): number =>
      PAD.left + (t1 === t0 ? 1 : (t - t0) / (t1 - t0)) * (w - bw);
    for (const [t, v] of s.points) ctx.fillRect(left(t), y(v), bw, y(0) - y(v));
    return;
  }
  ctx.lineWidth = 1.5;
  let labelX = Math.max(LABELS_X, PAD.left + ctx.measureText(o.title).width + LABELS_GAP);
  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.beginPath();
    s.points.forEach(([t, v], j) => {
      if (j === 0) ctx.moveTo(x(t), y(v));
      else ctx.lineTo(x(t), y(v));
    });
    ctx.stroke();
    const lastPoint = s.points.at(-1);
    // Room for the widest value on the axis, so a label doesn't come and go, or
    // move the next one, each time its value gains or loses a digit. Its own
    // value can be the wider one in a font whose digits differ in width.
    const valueWidth =
      lastPoint === undefined ? 0 : Math.max(axisWidth, ctx.measureText(fmt(lastPoint[1])).width);
    const right = labelX + ctx.measureText(`${s.label} `).width + valueWidth;
    // Left out whole rather than cut off; a shorter one after it may still fit.
    if (right > width - AXIS_GAP) continue;
    ctx.fillStyle = s.color;
    ctx.textBaseline = 'top';
    ctx.fillText(`${s.label}${lastPoint ? ` ${fmt(lastPoint[1])}` : ''}`, labelX, 4);
    labelX = right + LABELS_GAP;
  }
}
