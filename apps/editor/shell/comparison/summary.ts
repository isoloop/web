// The comparison's summary.md, from its result files: per pass, browser and
// size, each build's median over the rounds, and the Isoloop build's
// difference from each native build in the same round (the median of the
// rounds' differences, with the lowest and the highest).
import { cellOr, stoppedLabel } from 'compare/stopped';
import { MESSAGE, MIN_P95_SAMPLES, MIN_SAMPLES, median, type Figures } from './figures.ts';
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
    ['firstOutputMs', 'First output row shown, ms'],
    ['mainCpuS', 'Main thread busy, s', 2],
    ['rendererCpuS', 'CPU, all the page’s threads, s', 2],
    ['browserCpuS', 'CPU, the browser’s own process, s', 2],
    ['otherCpuS', 'CPU, other processes, s', 2],
    ['startMb', 'Memory before the open (PSS), MB'],
    ['peakMb', 'Peak memory, sampled (PSS), MB'],
    ['hwmMb', 'Peak memory, the kernel’s (RSS), MB'],
  ],
  typing: [
    ['echoSamples', 'Keys measured'],
    ['echoP50Ms', 'Key to changed text, median, ms', 1],
    ['echoP95Ms', 'Key to changed text, 95th percentile, ms', 1],
    ['echoMaxMs', 'Key to changed text, longest, ms', 1],
    ['keyFrameP50Ms', 'Key to the page’s next frame, median, ms', 1],
    ['keyFrameP95Ms', 'Key to the page’s next frame, 95th percentile, ms', 1],
    ['unshownKeys', 'Keys whose text never showed'],
    ['parseMs', 'Parse, from the file’s open, ms'],
  ],
  scroll: [
    ['frameSamples', 'Frames measured'],
    ['lateFrameShare', 'Late frames (over 25 ms), %', 1],
    ['longestFrameMs', 'Longest time between frames, ms'],
    ['readSamples', 'Page reads measured'],
    ['readP50Ms', 'Page read, median, ms', 1],
    ['readP95Ms', 'Page read, 95th percentile, ms', 1],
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
  ['echo', 'echoSamples'],
  ['keyFrame', 'keyFrameSamples'],
  ['read', 'readSamples'],
  ['lateFrame', 'frameSamples'],
  ['longestFrame', 'frameSamples'],
];

const show = (v: number | undefined, digits = 0): string =>
  v === undefined ? '–' : v.toFixed(digits);
const signed = (v: number, digits: number): string => (v > 0 ? '+' : '') + v.toFixed(digits);

/** `b` minus `a` in each round that has both. */
export function differences(a: readonly Result[], b: readonly Result[], key: string): number[] {
  return b.flatMap((r) => {
    const x = a.find((o) => o.round === r.round)?.figures[key];
    const y = r.figures[key];
    return x === undefined || y === undefined ? [] : [y - x];
  });
}

/** A row for each message type any of the runs counted, by name. */
const messageRows = (runs: readonly Result[]): Row[] =>
  [...new Set(runs.flatMap((r) => Object.keys(r.figures)))]
    .filter((k) => k.startsWith(MESSAGE))
    .toSorted()
    .map((k): Row => [k, `… of type \`${k.slice(MESSAGE.length)}\``]);

function cell(runs: readonly Result[], [key, , digits]: Row): string {
  const value = median(runs.flatMap((r) => r.figures[key] ?? []));
  if (value !== undefined) return show(value, digits);
  const count = NEEDS.find(([prefix]) => key.startsWith(prefix))?.[1];
  const samples = count && runs.flatMap((r) => r.figures[count] ?? []);
  if (samples && samples.length > 0 && key !== count) return 'too few';
  return cellOr('–', runs);
}

function diffCell(a: readonly Result[], b: readonly Result[], [key, , digits = 0]: Row): string {
  const ds = differences(a, b, key);
  const mid = median(ds);
  if (mid === undefined) return '–';
  const range = `${signed(Math.min(...ds), digits)} to ${signed(Math.max(...ds), digits)}`;
  return ds.length === 1 ? signed(mid, digits) : `${signed(mid, digits)} (${range})`;
}

/** The whole summary, as Markdown. */
export function summarize(results: readonly Result[], rejected: readonly Rejected[]): string {
  const out = ['# The editor’s three builds: summary', ''];
  out.push(
    `Medians over the rounds. A difference is the Isoloop build’s figure minus the other’s in the same round: the median, then the lowest and the highest. "Too few" is under ${MIN_SAMPLES} samples in every round, or ${MIN_P95_SAMPLES} for a 95th percentile.`,
    '',
  );
  for (const pass of PASSES) {
    const ofPass = results.filter((r) => r.pass === pass);
    if (ofPass.length === 0) continue;
    out.push(`## ${TITLES[pass]}`, '');
    const builds = BUILDS_OF[pass];
    const last = builds.at(-1);
    const others = builds.slice(0, -1);
    for (const engine of new Set(ofPass.map((r) => r.engine)))
      for (const mib of [...new Set(ofPass.map((r) => r.mib))].toSorted((a, b) => a - b)) {
        const here = ofPass.filter((r) => r.engine === engine && r.mib === mib);
        if (here.length === 0) continue;
        const of = (b: Build | undefined): Result[] => here.filter((r) => r.build === b);
        const rounds = new Set(here.map((r) => r.round)).size;
        out.push(`### ${engine}, ${mib} MiB, ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`, '');
        const heads = [
          'Figure',
          ...builds.map((b) => NAMES[b]),
          ...others.map((b) => `${last ? NAMES[last] : ''} − ${NAMES[b]}`),
        ];
        out.push(`| ${heads.join(' | ')} |`, `| --- |${' ---: |'.repeat(heads.length - 1)}`);
        for (const row of [...ROWS[pass], ...messageRows(here)]) {
          const cells = builds.map((b) => cell(of(b), row));
          if (cells.every((c) => c === '–')) continue;
          cells.push(...others.map((b) => diffCell(of(b), of(last), row)));
          out.push(`| ${row[1]} | ${cells.join(' | ')} |`);
        }
        out.push('');
        for (const r of here.filter((x) => x.stopped))
          out.push(`- ${NAMES[r.build]}, round ${r.round}: ${stoppedLabel(r)}`);
        if (here.some((x) => x.stopped)) out.push('');
      }
  }
  out.push('## Runs left out', '');
  if (rejected.length === 0) out.push('None.');
  for (const r of rejected)
    out.push(
      `- ${r.pass}, ${r.engine}, ${r.mib} MiB, ${NAMES[r.build]}, round ${r.round}: ${r.why.join('; ')}`,
    );
  return `${out.join('\n')}\n`;
}
