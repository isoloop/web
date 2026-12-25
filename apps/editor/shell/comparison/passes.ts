// The comparison's passes: what one page does, in one build, for one file.
// Each page has a browser and a fresh profile of its own, on a disk.
//
// | pass          | builds                    | what the page does                                              |
// | ------------- | ------------------------- | --------------------------------------------------------------- |
// | `undisturbed` | all three                 | parses the file, and nothing else                               |
// | `typing`      | all three                 | types in the query box during the parse                         |
// | `scroll`      | all three                 | scrolls the input viewer and jumps to unread pages during it    |
// | `crash`       | Isoloop, Native + worker  | presses the engine's Crash once, at a set share of the file     |
// | `readers`     | Isoloop, its own build    | parses with `?read=watch` and `?read=topic`, counting messages  |
// | `files`       | Isoloop                   | keeps the opened file, then generates one of the same size      |
//
// Every pass runs on the published build but `readers`, which needs the kernel's
// inspection feed: its build opens the feed to the page (src/compare-feed.ts).
//
// The query stays the page's default, none, so the output is every line of
// the file. The typed text is never a valid query, so typing publishes no
// plan, and each key changes the error line, which repeats the text: that is
// the text whose change the typing figure waits for, in every build.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  chromium,
  firefox,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Page,
} from '@playwright/test';
import { cpuDelta, cpuOf, pageMetrics, processes, type Proc } from 'compare/probes';
import { PORTS } from '../src/remotes.ts';
import { scriptOf, type Script } from './loaded.ts';
import { sampleMemory, type Peak } from './memory.ts';
import {
  countMessages,
  countsBetween,
  readCounts,
  STATS_TOPIC,
  type ThreadCounts,
} from './messages.ts';
import { installProbe, type ArmOptions, type Snapshot } from './probe.ts';

export const ENGINES = { chromium, firefox } as const;
export type EngineName = keyof typeof ENGINES;

export const PASSES = ['undisturbed', 'typing', 'scroll', 'crash', 'readers', 'files'] as const;
export type Pass = (typeof PASSES)[number];

export type Build = 'native' | 'native-workers' | 'isoloop' | 'isoloop:watch' | 'isoloop:topic';

/** What each pass compares, in the order the first round runs it. */
export const BUILDS_OF: Readonly<Record<Pass, readonly Build[]>> = {
  undisturbed: ['native', 'native-workers', 'isoloop'],
  typing: ['native', 'native-workers', 'isoloop'],
  scroll: ['native', 'native-workers', 'isoloop'],
  // Nothing restarts an engine on the main thread (decision 93).
  crash: ['native-workers', 'isoloop'],
  readers: ['isoloop:watch', 'isoloop:topic'],
  // The generator and "keep for later" need the kernel (decisions 5 and 84).
  files: ['isoloop'],
};

const PATHS: Readonly<Record<Build, string>> = {
  native: 'native/',
  'native-workers': 'native-workers/',
  isoloop: '',
  'isoloop:watch': '?read=watch',
  'isoloop:topic': '?read=topic',
};

export const SHELL = `http://localhost:${PORTS.shell}/`;
/** Where the comparison's own build is served (src/compare-feed.ts), for the `readers` pass only. */
export const COMPARE_SHELL = `http://localhost:${PORTS.devShell}/`;
export const VIEWPORT = { width: 1400, height: 900 };

/** Not a query at any length, so nothing typed is ever published (query/compile.ts). */
export const TYPED = 'level error service api';

/** What to press for key `n`: the text letter by letter, then back to its first letter, and again. */
export function keyAt(n: number, text: string = TYPED): string {
  const back = text.length - 1;
  if (n < text.length) return text.charAt(n);
  const at = (n - text.length) % (2 * back);
  return at < back ? 'Backspace' : text.charAt(at - back + 1);
}

/**
 * When key `n` is due, ms from the first. The time between two keys varies
 * by up to a frame: at an even 100 ms, six frames at 60 Hz, every key would
 * fall at the same point of a frame, and the median would be that point's.
 */
export const keyDue = (n: number, everyMs: number): number =>
  n * everyMs + ((n * 0.618_033_988_75) % 1) * (1_000 / 60);

export interface PassOptions {
  /** Where the browser profiles go: a folder on a disk. */
  profiles: string;
  /** How long the page rests between being ready and opening the file, ms. */
  settleMs: number;
  /** The time between two keys, ms. */
  keyMs: number;
  /** The share of the file at which the engine is crashed. */
  crashAt: number;
  /** How often memory is sampled, ms; 0 for never. */
  memoryMs: number;
  /** The longest a parse may take, ms. */
  timeoutMs: number;
  /** The longest the page may take over one small question, ms. */
  answerMs: number;
}

export interface Run {
  pass: Pass;
  engine: EngineName;
  build: Build;
  mib: number;
  file: string;
}

/** CPU seconds from the file's open to the parse's end (Chromium). */
export interface Cpu {
  /** The main thread's time in tasks. */
  mainThread: number;
  /** The page's process: every thread of it, the workers' included. */
  renderer: number;
  /** The browser's own process, which does the page's file storage work. */
  browser: number;
  /** Every other process. */
  other: number;
}

export interface Measured {
  /** The build's page stopped: a result ({@link settle}). */
  stopped: boolean;
  /** The browser or the runner failed: no result, so the round runs again. */
  failed?: boolean;
  stage?: string;
  error?: string;
  browserVersion?: string;
  snapshot?: Snapshot;
  /** The share of the file the engine was to be crashed at. */
  crashAt?: number;
  /** When each key was sent, on the page's clock. */
  sent?: number[];
  cpu?: Cpu;
  memory?: Peak;
  messages?: ThreadCounts;
  scripts?: Script[];
  /** Workers started after the file was opened, by their script. */
  lateWorkers?: string[];
  errors: string[];
}

/**
 * How far the page's clock is ahead of this process's, ms: the middle of the
 * quickest of a few round trips. Key latency is measured from the moment the
 * key was sent, since Firefox stamps a key event only when the main thread
 * gets to it, which would hide the wait.
 */
async function clockOffset(page: Page): Promise<number> {
  let best = { trip: Infinity, offset: 0 };
  for (let i = 0; i < 20; i += 1) {
    const from = performance.now();
    // oxlint-disable-next-line no-await-in-loop -- one round trip at a time
    const there = await page.evaluate(() => window.compareProbe.now());
    const to = performance.now();
    if (to - from < best.trip) best = { trip: to - from, offset: there - (from + to) / 2 };
  }
  return best.offset;
}

/** Sends keys by the clock ({@link keyDue}), whether or not the page keeps up, until `stop` is called. */
function typeKeys(
  page: Page,
  offset: number,
  { keyMs: everyMs, answerMs }: PassOptions,
): () => Promise<number[]> {
  const sent: number[] = [];
  const waiting: Promise<unknown>[] = [];
  const start = performance.now();
  let on = true;
  let timer: NodeJS.Timeout | undefined;
  const next = (): void => {
    if (!on) return;
    const key = keyAt(sent.length);
    sent.push(performance.now() + offset);
    waiting.push(page.keyboard.press(key).catch(() => {}));
    timer = setTimeout(next, Math.max(0, start + keyDue(sent.length, everyMs) - performance.now()));
  };
  next();
  return async () => {
    on = false;
    clearTimeout(timer);
    // A page that stopped answering never takes its last keys.
    await timeLimit(answerMs, 'answer to the keys', Promise.all(waiting)).catch(() => {});
    return sent;
  };
}

const cpuBetween = (
  before: Proc[],
  after: Proc[],
  main: { before: Record<string, number>; after: Record<string, number> },
): Cpu => {
  const types = new Set(after.map((p) => p.type));
  let other = 0;
  for (const t of types)
    if (t !== 'renderer' && t !== 'browser') other += cpuDelta(before, after, t);
  return {
    mainThread: (main.after['TaskDuration'] ?? 0) - (main.before['TaskDuration'] ?? 0),
    renderer: cpuDelta(before, after, 'renderer'),
    browser: cpuDelta(before, after, 'browser'),
    other,
  };
};

const input = (page: Page) =>
  page.getByRole('region', { name: 'Files' }).locator('input[type=file]');

/** Waits for both parts, then arms the probe. */
async function ready(page: Page, options: PassOptions, arm: ArmOptions): Promise<void> {
  await page.locator('.status-bar [data-engine="ready"]').waitFor();
  await page.locator('[data-surface="editor"] output[data-engine="ready"]').waitFor();
  await page.locator('[data-controls="engine"] button[name="crash"]:enabled').waitFor();
  await sleep(options.settleMs);
  await timeLimit(
    options.answerMs,
    'answer to the probe’s start',
    page.evaluate((o) => window.compareProbe.arm(o), arm),
  );
  // The totals from before the file is opened, to count from.
  if (arm.feed !== undefined)
    await timeLimit(
      10_000,
      'totals from the inspection feed',
      page.evaluate(() => window.compareProbe.sampled),
    );
}

/** The build didn't finish in the time every build gets. */
export class Overran extends Error {}

const timeLimit = async <T>(
  ms: number,
  what: string,
  work: Promise<T>,
  Late: new (message: string) => Error = Error,
): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Late(`no ${what} in ${ms / 1_000} s`)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
};

/** Keeps the open file, then generates one of the same size. */
async function filesPass(page: Page, run: Run, ms: number): Promise<void> {
  const region = page.getByRole('region', { name: 'Files' });
  const act = async (label: string, button: string): Promise<void> => {
    const done = page.evaluate((l) => window.compareProbe.action(l), label);
    await region.getByRole('button', { name: button, exact: true }).click();
    await timeLimit(ms, `end to "${button}"`, done, Overran);
  };
  await act('keep', 'Keep for later');
  await region.getByRole('button', { name: 'Generate', exact: true }).click();
  await region.getByRole('combobox').selectOption(String(run.mib));
  await act('generate', 'Generate logs');
}

/** The probe's readings. A page that doesn't give them any more has stopped. */
const snapshotOf = (page: Page, ms: number): Promise<Snapshot> =>
  timeLimit(
    ms,
    'answer from the page',
    page.evaluate(() => window.compareProbe.snapshot()),
    Overran,
  );

const ARM: Readonly<Record<Pass, (o: PassOptions) => ArmOptions>> = {
  undisturbed: () => ({}),
  typing: () => ({ typing: true }),
  scroll: () => ({ scroll: { pxPerSec: 4_000, scrollMs: 1_000, jumps: 10, jumpMs: 100 } }),
  crash: (o) => ({ crashAt: o.crashAt }),
  readers: () => ({ feed: STATS_TOPIC }),
  files: () => ({}),
};

async function measure(
  context: BrowserContext,
  browser: Browser,
  run: Run,
  options: PassOptions,
  out: Measured,
  atEnd: (() => unknown)[],
): Promise<void> {
  const { pass } = run;
  /** Every small question to the page or the browser has a limit: a hung page answers none. */
  const soon = <T>(what: string, work: Promise<T>): Promise<T> =>
    timeLimit(options.answerMs, what, work);
  out.browserVersion = browser.version();
  if (pass === 'crash') out.crashAt = options.crashAt;
  const scripts = new Map<string, Script>();
  context.on('request', (r) => {
    const script = scriptOf(r.url());
    if (script) scripts.set(r.url(), script);
  });
  await context.addInitScript(installProbe);
  if (pass === 'readers') await countMessages(context);
  const page = context.pages()[0] ?? (await context.newPage());
  page.on('pageerror', (e) => out.errors.push(e.message));

  out.stage = 'load';
  await page.goto(new URL(PATHS[run.build], pass === 'readers' ? COMPARE_SHELL : SHELL).href);
  await ready(page, options, ARM[pass](options));
  const lateWorkers: string[] = [];
  page.on('worker', (w) => lateWorkers.push(new URL(w.url()).pathname));

  // CPU and memory only where the page is left alone: reading them costs a little.
  let cdp: CDPSession | undefined;
  if (pass === 'undisturbed' && run.engine === 'chromium') {
    cdp = await context.newCDPSession(page);
    await soon('answer about CPU', cdp.send('Performance.enable', { timeDomain: 'timeTicks' }));
  }
  const before = cdp && {
    procs: await soon('list of processes', processes(browser)),
    main: await soon('answer about CPU', pageMetrics(cdp)),
  };
  const pids = before ? [...cpuOf(before.procs, 'renderer').keys()] : [];
  const stopSampling =
    before && options.memoryMs > 0 ? sampleMemory(pids, options.memoryMs) : undefined;
  if (stopSampling) atEnd.push(stopSampling);
  const offset = pass === 'typing' ? await soon('answer about the clock', clockOffset(page)) : 0;
  if (pass === 'typing') await page.locator('[data-query] input').focus();
  const counted = pass === 'readers' ? await soon('message counts', readCounts(page)) : undefined;

  out.stage = 'parse';
  const ended = page.evaluate(() => window.compareProbe.ended);
  // The parse can end before this is awaited: a page that stops then rejects it early.
  ended.catch(() => {});
  await input(page).setInputFiles(run.file);
  const stopTyping = pass === 'typing' ? typeKeys(page, offset, options) : undefined;
  try {
    await timeLimit(options.timeoutMs, 'end to the parse', ended, Overran);
  } finally {
    const sent = await stopTyping?.();
    if (sent) out.sent = sent;
  }
  if (cdp && before) {
    const main = await soon('answer about CPU', pageMetrics(cdp));
    const procs = await soon('list of processes', processes(browser));
    out.cpu = cpuBetween(before.procs, procs, { before: before.main, after: main });
    const memory = stopSampling?.();
    if (memory) out.memory = memory;
    if ([...cpuOf(procs, 'renderer').keys()].some((id) => !pids.includes(id)))
      out.errors.push('the page got another process during the parse');
  }
  // A page that says it stopped has no more to give.
  out.snapshot = await snapshotOf(page, options.answerMs);
  if (out.snapshot.stop !== undefined) return;
  out.stage = 'end';
  // The last redraw, and the strip's own last figure.
  await sleep(700);
  if (counted) {
    const after = await soon('message counts', readCounts(page));
    out.messages = { ...countsBetween(counted, after), threads: after.threads, of: after.of };
    await timeLimit(
      10_000,
      'totals from the inspection feed',
      page.evaluate(() => window.compareProbe.settled),
    );
  }
  if (pass === 'files') {
    out.stage = 'files';
    await filesPass(page, run, options.timeoutMs);
  }
  out.snapshot = await snapshotOf(page, options.answerMs);
  out.scripts = [...scripts.values()];
  out.lateWorkers = lateWorkers;
}

/** Error text without terminal colours, local paths or a stack: results are public. */
export const plainError = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e))
    // oxlint-disable-next-line no-control-regex -- Playwright's terminal colours
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/(?:\/[\w.@+-]+){3,}/g, '<path>')
    .split('\n')[0]
    ?.trim() ?? '';

/**
 * Whether a run that ended early is the build's result or the runner's fault.
 *
 * - **A result:** the page said its engine or its parse stopped, the page
 *   crashed or stopped answering, or the build didn't finish in the time every
 *   build gets. Running
 *   that one again would drop the slowest build's rounds and keep the others'.
 * - **No result, so the round runs again:** anything else thrown, such as a
 *   browser that didn't launch, a page that didn't load or the feed not answering.
 */
export function settle(out: Measured, crashed: boolean, thrown?: unknown): void {
  const stop = out.snapshot?.stop;
  // Out of time before the page even had the file: the runner's fault.
  const overran = thrown instanceof Overran && !(out.snapshot && out.snapshot.opened === undefined);
  if (stop !== undefined || crashed || overran) {
    out.stopped = true;
    out.error = plainError(stop ?? (crashed ? 'the page crashed' : thrown));
  } else if (thrown !== undefined) {
    out.failed = true;
    out.error = plainError(thrown);
  } else delete out.stage;
}

/** Ends the browser this run started on `profile`, a folder no other program has. */
function endBrowser(profile: string): void {
  if (!existsSync('/proc')) return;
  for (const id of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    try {
      const args = readFileSync(`/proc/${id}/cmdline`, 'utf8');
      if (Number(id) !== process.pid && args.includes(profile)) process.kill(Number(id), 'SIGKILL');
    } catch {
      // It ended by itself, or isn't this user's.
    }
  }
}

/** Opens a page of its own for `run`, and measures it. */
export async function runPage(run: Run, options: PassOptions): Promise<Measured> {
  const out: Measured = { stopped: false, stage: 'launch', errors: [] };
  const profile = mkdtempSync(join(options.profiles, 'profile-'));
  let context: BrowserContext | undefined;
  let crashed = false;
  let thrown: unknown;
  /** What has to stop however the page ends, or it would keep this process alive. */
  const atEnd: (() => unknown)[] = [];
  try {
    context = await ENGINES[run.engine].launchPersistentContext(profile, { viewport: VIEWPORT });
    const browser = context.browser();
    if (!browser) throw new Error('no browser behind the persistent context');
    const crash = (page: Page) => page.on('crash', () => (crashed = true));
    for (const page of context.pages()) crash(page);
    context.on('page', crash);
    // The parse, a keep and a generate at their longest, and time for the rest:
    // past this, some call to the page never came back.
    await timeLimit(
      3 * options.timeoutMs + 12 * options.answerMs + options.settleMs,
      'end to the page',
      measure(context, browser, run, options, out, atEnd),
    );
  } catch (e) {
    thrown = e ?? new Error('unknown');
    // What the page itself says, when it still answers.
    const page = context?.pages()[0];
    try {
      if (page) out.snapshot = await snapshotOf(page, options.answerMs);
    } catch (silent) {
      // Once it had the file, a page that answers nothing has stopped, whichever call found out.
      const opened = out.stage !== 'launch' && out.stage !== 'load';
      if (silent instanceof Overran && opened && !(thrown instanceof Overran)) thrown = silent;
    }
  } finally {
    for (const stop of atEnd) stop();
    // A browser that doesn't close would run beside the next page.
    if (context)
      await timeLimit(30_000, 'end to the browser', context.close()).catch(() =>
        endBrowser(profile),
      );
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  out.errors = out.errors.map(plainError);
  settle(out, crashed, thrown);
  return out;
}
