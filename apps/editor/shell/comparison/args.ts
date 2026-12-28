// The comparison's command line.
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { SIZES_MIB } from 'editor-generator';
import { ENGINES, PASSES, type EngineName, type Pass } from './passes.ts';

export interface Args {
  passes: readonly Pass[];
  engines: readonly EngineName[];
  sizes: Readonly<Record<Pass, readonly number[]>>;
  rounds: number;
  out: string;
  profiles: string | undefined;
  crashAt: number;
  keyMs: number;
  memoryMs: number;
  settleMs: number;
  timeoutMs: number;
  retries: number;
  build: boolean;
  summaryOnly: boolean;
}

const isPass = (x: string): x is Pass => (PASSES as readonly string[]).includes(x);
const isEngine = (x: string): x is EngineName => Object.hasOwn(ENGINES, x);

function numbers(text: string, option: string): number[] {
  const out = text.split(',').map(Number);
  if (out.length === 0 || out.some((n) => !(n > 0)))
    throw new Error(`${option}: not a size: ${text}`);
  return out;
}

function number(option: string, text: string, min: number, max = Infinity): number {
  const n = Number(text);
  if (text === '' || !(n >= min && n <= max)) throw new Error(`--${option}: ${text}`);
  return n;
}

/** A number of times: a whole one. */
function whole(option: string, text: string, min: number): number {
  const n = number(option, text, min);
  if (!Number.isInteger(n)) throw new Error(`--${option}: not a whole number: ${text}`);
  return n;
}

/** The passes whose sizes have no default: they need a parse long enough for their samples. */
const DURING: ReadonlySet<Pass> = new Set(['typing', 'scroll', 'crash', 'readers']);

const isOffered = (n: number): boolean => SIZES_MIB.some((s) => s === n);

/** The sizes a pass runs at when none are given. */
const own = (p: Pass): number[] => (DURING.has(p) ? [] : [...SIZES_MIB]);

export function readArgs(argv: string[]): Args {
  const { values: v } = parseArgs({
    args: argv,
    options: {
      passes: { type: 'string', default: PASSES.join(',') },
      engines: { type: 'string', default: 'chromium,firefox' },
      sizes: { type: 'string', multiple: true, default: [] },
      rounds: { type: 'string', default: '5' },
      out: { type: 'string', default: 'comparison-results' },
      profiles: { type: 'string' },
      'crash-at': { type: 'string', default: '0.5' },
      'key-ms': { type: 'string', default: '100' },
      'memory-ms': { type: 'string', default: '250' },
      'settle-ms': { type: 'string', default: '1000' },
      'timeout-s': { type: 'string', default: '300' },
      retries: { type: 'string', default: '2' },
      'no-build': { type: 'boolean', default: false },
      'summary-only': { type: 'boolean', default: false },
    },
  });
  const passes = v.passes.split(',').map((p) => {
    if (!isPass(p)) throw new Error(`--passes: ${p} is none of ${PASSES.join(', ')}`);
    return p;
  });
  const engines = v.engines.split(',').map((e) => {
    if (!isEngine(e))
      throw new Error(`--engines: ${e} is none of ${Object.keys(ENGINES).join(', ')}`);
    return e;
  });
  const sizes: Record<Pass, number[]> = {
    undisturbed: own('undisturbed'),
    typing: own('typing'),
    scroll: own('scroll'),
    crash: own('crash'),
    readers: own('readers'),
    files: own('files'),
  };
  for (const s of v.sizes) {
    const [name, list] = s.split('=');
    if (list === undefined) for (const p of PASSES) sizes[p] = numbers(s, '--sizes');
    else if (name && isPass(name)) sizes[name] = numbers(list, '--sizes');
    else throw new Error(`--sizes: no pass ${name}`);
  }
  const args: Args = {
    passes,
    engines,
    sizes,
    rounds: whole('rounds', v.rounds, 1),
    out: v.out,
    profiles: v.profiles,
    crashAt: number('crash-at', v['crash-at'], 0, 1),
    keyMs: number('key-ms', v['key-ms'], 10),
    memoryMs: number('memory-ms', v['memory-ms'], 0),
    settleMs: number('settle-ms', v['settle-ms'], 0),
    timeoutMs: number('timeout-s', v['timeout-s'], 1) * 1_000,
    retries: whole('retries', v.retries, 0),
    build: !v['no-build'],
    summaryOnly: v['summary-only'],
  };
  if (!args.summaryOnly)
    for (const p of passes)
      if (sizes[p].length === 0)
        throw new Error(`give the ${p} pass its sizes: --sizes ${p}=60,200`);
  // It picks the size in the page's own list.
  const odd = passes.includes('files') ? sizes.files.filter((n) => !isOffered(n)) : [];
  if (!args.summaryOnly && odd.length > 0)
    throw new Error(
      `the files pass generates a file with the page's control, which offers ${SIZES_MIB.join(', ')} MiB, not ${odd.join(', ')}: give it one with --sizes files=60, after any --sizes for every pass`,
    );
  return args;
}

/** The builds in the order a round runs them: each round starts one further along. */
export function rotated<T>(xs: readonly T[], round: number): T[] {
  const from = xs.length === 0 ? 0 : (round - 1) % xs.length;
  return [...xs.slice(from), ...xs.slice(0, from)];
}

/** How many CPUs this process may use, for run.json: never which ones they are. */
export const cpus = (): number => availableParallelism();
