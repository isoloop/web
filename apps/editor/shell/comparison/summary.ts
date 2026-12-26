// The comparison's summary.md, from its result files: per pass, browser and
// size, each build's median over the rounds with its lowest and highest, and the Isoloop build's
// difference from each native build in the same round (the median of the
// rounds' differences, with the lowest and the highest).
import { cellOr, stoppedLabel } from 'compare/stopped';
import type { Args } from './args.ts';
import {
  DISAGREE,
  MESSAGE,
  MIN_MEMORY_SAMPLES,
  MIN_P95_SAMPLES,
  MIN_SAMPLES,
  READ_FRAMES,
  median,
  type Figures,
} from './figures.ts';
import { BUILDS_OF, PASSES, type Build, type EngineName, type Pass } from './passes.ts';

export interface Result {
  pass: Pass;
  engine: EngineName;
  build: Build;
  mib: number;
  round: number;
  stopped: boolean;
  stage?: string | undefined;
  error?: string | undefined;
  figures: Figures;
}
/** A run left out, and why. */
export interface Rejected {
  pass: Pass;
  engine: EngineName;
  build: Build;
  mib: number;
  round: number;
  /** Which try at the round this was, from 1. */
  attempt: number;
  why: string[];
}

const NAMES: Readonly<Record<Build, string>> = {
  native: 'Native',
  'native-workers': 'Native + worker',
  isoloop: 'Isoloop',
  'isoloop:watch': '`useWatch`',
  'isoloop:topic': '`useTopic`',
};

const TITLES: Readonly<Record<Pass, string>> = {
  undisturbed: 'The parse alone',
  typing: 'Typing during the parse',
  scroll: 'Scrolling and page reads during the parse',
  crash: 'The engine crashes during the parse',
  readers: '`useWatch` and `useTopic` on `parse.stats`',
  files: 'Keep and generate',
};

type Row = readonly [key: string, label: string, digits?: number];

/** The rows of each pass's tables. A row no build has a figure for is left out. */
const ROWS: Readonly<Record<Pass, readonly Row[]>> = {
  undisturbed: [
    ['parseMs', 'Parse, from the file’s open, ms'],
    ['firstProgressMs', 'First progress shown, ms'],
    ['firstOutputChangedMs', 'First output row on the page, ms'],
    ['firstOutputPaintedMs', 'First output row painted, ms'],
    ['mainCpuS', 'Main thread busy, s', 2],
    ['rendererCpuS', 'CPU, all the page’s threads, s', 2],
    ['browserCpuS', 'CPU, the browser’s own process, s', 2],
    ['otherCpuS', 'CPU, other processes, s', 2],
    ['startMb', 'Memory before the open (PSS), MB'],
    ['peakMb', 'Peak memory, sampled (PSS), MB'],
    ['hwmMb', 'Peak memory, the kernel’s (RSS), MB'],
  ],
  typing: [
    ['keyPaintedSamples', 'Keys measured'],
    ['keyChangedP50Ms', 'Key to changed text on the page, median, ms', 1],
    ['keyChangedP95Ms', 'Key to changed text on the page, 95th percentile, ms', 1],
    ['keyChangedMaxMs', 'Key to changed text on the page, longest, ms', 1],
    ['keyPaintedP50Ms', 'Key to changed text painted, median, ms', 1],
    ['keyPaintedP95Ms', 'Key to changed text painted, 95th percentile, ms', 1],
    ['keyPaintedMaxMs', 'Key to changed text painted, longest, ms', 1],
    ['keyFrameP50Ms', 'Key to the page’s next frame painted, median, ms', 1],
    ['keyFrameP95Ms', 'Key to the page’s next frame painted, 95th percentile, ms', 1],
    ['unshownKeys', 'Keys whose text never showed'],
    ['parseMs', 'Parse, from the file’s open, ms'],
  ],
  scroll: [
    ['frameSamples', 'Frames measured'],
    ['lateFrameShare', 'Late frames (over 25 ms), %', 1],
    ['longestFrameMs', 'Longest time between frames, ms'],
    ['readPaintedSamples', 'Page reads measured'],
    ['readChangedP50Ms', 'Page read, rows on the page, median, ms', 1],
    ['readChangedP95Ms', 'Page read, rows on the page, 95th percentile, ms', 1],
    ['readPaintedP50Ms', 'Page read, rows painted, median, ms', 1],
    ['readPaintedP95Ms', 'Page read, rows painted, 95th percentile, ms', 1],
    ['parseMs', 'Parse, from the file’s open, ms'],
  ],
  crash: [
    ['crashShare', 'Parsed at the crash, % of the file', 1],
    ['restartMs', 'Crash to the new engine’s first progress, ms'],
    ['caughtUpMs', 'Crash to past the crash point, ms'],
    ['againMiB', 'Parsed again, MiB', 2],
    ['parseMs', 'Parse, from the file’s open, ms'],
  ],
  readers: [
    ['topicRecords', 'Records published on the topic'],
    ['received', 'Values the reader received (the inspection feed)'],
    ['readerMessages', 'Messages that brought them'],
    ['missed', 'Records missed in gaps'],
    ['furthestBehind', 'Furthest behind, records'],
    ['statsShown', 'Values the editor was handed'],
    ['messages', 'Messages all threads posted, from the open to 0.7 s after the parse'],
  ],
  files: [
    ['keepMs', '“Keep for later”, ms'],
    ['generateMs', '“Generate logs”, ms'],
  ],
};

/** Figures that need {@link MIN_SAMPLES} samples, and the count that says so. */
const NEEDS: readonly (readonly [prefix: string, count: string])[] = [
  ['keyChanged', 'keyChangedSamples'],
  ['keyPainted', 'keyPaintedSamples'],
  ['keyFrame', 'keyFrameSamples'],
  ['readChanged', 'readChangedSamples'],
  ['readPainted', 'readPaintedSamples'],
  ['lateFrame', 'frameSamples'],
  ['longestFrame', 'frameSamples'],
  ['peakMb', 'memorySamples'],
];

const show = (v: number | undefined, digits = 0): string =>
  v === undefined ? '–' : v.toFixed(digits);
const signed = (v: number, digits: number): string => (v > 0 ? '+' : '') + v.toFixed(digits);

/** A run's figure. A message type nobody posted is 0, not a figure the page couldn't give. */
const figureOf = (r: Result, key: string): number | undefined =>
  r.figures[key] ?? (key.startsWith(MESSAGE) && !r.stopped ? 0 : undefined);

/** How many rounds a cell holds, when that's fewer than the run asked for. */
const held = (n: number, asked: number): string => (n < asked ? `, ${n} of ${asked}` : '');

/** `b` minus `a` in each round that has both. */
export function differences(a: readonly Result[], b: readonly Result[], key: string): number[] {
  return b.flatMap((r) => {
    const other = a.find((o) => o.round === r.round);
    const x = other && figureOf(other, key);
    const y = figureOf(r, key);
    return x === undefined || y === undefined ? [] : [y - x];
  });
}

/** A row for each message type any of the runs counted, by name. */
const messageRows = (runs: readonly Result[]): Row[] =>
  [...new Set(runs.flatMap((r) => Object.keys(r.figures)))]
    .filter((k) => k.startsWith(MESSAGE))
    .toSorted()
    .map((k): Row => [k, `… of type \`${k.slice(MESSAGE.length)}\``]);

function cell(runs: readonly Result[], [key, , digits]: Row, asked: number): string {
  const values = runs.flatMap((r) => figureOf(r, key) ?? []);
  const value = median(values);
  if (value !== undefined) {
    const [low, high] = [Math.min(...values), Math.max(...values)].map((v) => show(v, digits));
    // Nothing to add when every round shows the same.
    const range = low === high ? '' : ` (${low} to ${high})`;
    return show(value, digits) + range + held(values.length, asked);
  }
  const count = NEEDS.find(([prefix]) => key.startsWith(prefix))?.[1];
  const samples = count && runs.flatMap((r) => r.figures[count] ?? []);
  if (samples && samples.length > 0 && key !== count) return 'too few';
  const none = cellOr('–', runs);
  return none === '–' ? none : none + held(runs.length, asked);
}

function diffCell(
  a: readonly Result[],
  b: readonly Result[],
  [key, , digits = 0]: Row,
  asked: number,
): string {
  const ds = differences(a, b, key);
  const mid = median(ds);
  if (mid === undefined) return '–';
  const range = `${signed(Math.min(...ds), digits)} to ${signed(Math.max(...ds), digits)}`;
  const text = ds.length === 1 ? signed(mid, digits) : `${signed(mid, digits)} (${range})`;
  return text + held(ds.length, asked);
}

const READ_HEADS = ['2 frames or fewer', '3 frames', '4 frames', '5 or more'];

/** How many frames the page reads took, a row for each build, of all its rounds together. */
function readFrameRows(builds: readonly Build[], of: (b: Build) => readonly Result[]): string[] {
  const rows = builds.flatMap((b) => {
    const counts = READ_HEADS.map((_, i) =>
      of(b).reduce((sum, r) => sum + (r.figures[`${READ_FRAMES}${i + 2}`] ?? 0), 0),
    );
    const all = counts.reduce((a, c) => a + c, 0);
    if (all === 0) return [];
    const shares = counts.map((c) => `${((100 * c) / all).toFixed(0)}%`);
    return [`| ${[NAMES[b], all, ...shares].join(' | ')} |`];
  });
  if (rows.length === 0) return [];
  return [
    'How many of the page’s own frames a page read took, from when the jump was due to the frame that paints the rows, over all rounds:',
    '',
    `| Build | Page reads | ${READ_HEADS.join(' | ')} |`,
    `| --- |${' ---: |'.repeat(READ_HEADS.length + 1)}`,
    ...rows,
    '',
  ];
}

/** How often a round ran again because the readers' two sources disagreed: once for each try. */
const disagreed = (rejected: readonly Rejected[]): number =>
  new Set(
    rejected
      .filter((r) => r.why.some((w) => w.startsWith(DISAGREE)))
      .map((r) => `${r.round} ${r.attempt}`),
  ).size;

/** What the run was to measure: `args` in run.json. */
export type Asked = Pick<Args, 'passes' | 'engines' | 'sizes' | 'rounds'>;

/** The whole summary, as Markdown. */
export function summarize(
  results: readonly Result[],
  rejected: readonly Rejected[],
  { passes, engines, sizes, rounds: asked }: Asked,
): string {
  const out = ['# The editor’s three builds: summary', ''];
  out.push(
    `Medians over the rounds, with the lowest and the highest round when they differ. A difference is the Isoloop build’s figure minus the other’s in the same round: the median, then the lowest and the highest. "Too few" is under ${MIN_SAMPLES} samples in every round, ${MIN_P95_SAMPLES} for a 95th percentile, or ${MIN_MEMORY_SAMPLES} for the sampled peak of memory. "3 of 5" after a figure: only 3 of the 5 rounds gave one, since the others stopped, were left out, weren’t reached or had too few samples. A build that stopped in a round that was left out for another reason is only under “Runs left out”, not by its figures. “On the page” is when the page’s DOM had the change, and “painted” when the browser was about to paint the frame that shows it.`,
    '',
  );
  for (const pass of PASSES) {
    const ofPass = results.filter((r) => r.pass === pass);
    const outOfPass = rejected.filter((r) => r.pass === pass);
    const all = [...ofPass, ...outOfPass];
    const wanted = passes.includes(pass);
    if (all.length === 0 && !wanted) continue;
    out.push(`## ${TITLES[pass]}`, '');
    const builds = BUILDS_OF[pass];
    const last = builds.at(-1);
    const others = builds.slice(0, -1);
    for (const engine of new Set([...(wanted ? engines : []), ...all.map((r) => r.engine)]))
      for (const mib of [
        ...new Set([...(wanted ? sizes[pass] : []), ...all.map((r) => r.mib)]),
      ].toSorted((a, b) => a - b)) {
        const here = ofPass.filter((r) => r.engine === engine && r.mib === mib);
        const outHere = outOfPass.filter((r) => r.engine === engine && r.mib === mib);
        const of = (b: Build | undefined): Result[] => here.filter((r) => r.build === b);
        const rounds = new Set(here.map((r) => r.round)).size;
        const many = rounds < asked ? `${rounds} of ${asked}` : `${rounds}`;
        out.push(`### ${engine}, ${mib} MiB, ${many} ${many === '1' ? 'round' : 'rounds'}`, '');
        if (pass === 'readers')
          out.push(
            `Tries left out because the feed and the counting script disagreed: ${disagreed(outHere)}.`,
            '',
          );
        if (here.length === 0) {
          out.push(
            outHere.length === 0
              ? 'No page was measured.'
              : 'No round was kept: see “Runs left out”.',
            '',
          );
          continue;
        }
        const heads = [
          'Figure',
          ...builds.map((b) => NAMES[b]),
          ...others.map((b) => `${last ? NAMES[last] : ''} − ${NAMES[b]}`),
        ];
        out.push(`| ${heads.join(' | ')} |`, `| --- |${' ---: |'.repeat(heads.length - 1)}`);
        for (const row of [...ROWS[pass], ...messageRows(here)]) {
          const cells = builds.map((b) => cell(of(b), row, asked));
          if (cells.every((c) => c === '–')) continue;
          cells.push(...others.map((b) => diffCell(of(b), of(last), row, asked)));
          out.push(`| ${row[1]} | ${cells.join(' | ')} |`);
        }
        out.push('');
        if (pass === 'scroll') out.push(...readFrameRows(builds, of));
        for (const r of here.filter((x) => x.stopped))
          out.push(`- ${NAMES[r.build]}, round ${r.round}: ${stoppedLabel(r)}`);
        if (here.some((x) => x.stopped)) out.push('');
      }
  }
  out.push('## Runs left out', '');
  if (rejected.length === 0) out.push('None.');
  for (const r of rejected)
    out.push(
      `- ${r.pass}, ${r.engine}, ${r.mib} MiB, ${NAMES[r.build]}, round ${r.round}, try ${r.attempt}: ${r.why.join('; ')}`,
    );
  return `${out.join('\n')}\n`;
}
