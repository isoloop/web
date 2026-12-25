// The comparison of the editor's three builds (README.md): each page alone, in
// a browser and a fresh profile of its own, against the built app from
// scripts/serve.ts, for a number of rounds. Each round runs the builds in
// another order.
//
//   pnpm compare --passes undisturbed --sizes 1,10 --rounds 1
//   pnpm compare --sizes typing=60 --sizes scroll=60 --sizes crash=60 --sizes readers=60
//
// Options (every one has a default but the sizes of the passes that act
// during a parse, which have to be long enough for their samples):
//   --passes       undisturbed, typing, scroll, crash, readers, files
//   --engines      chromium, firefox
//   --sizes        MiB, for every pass (`1,10`) or one (`typing=60`); repeatable
//   --rounds       default 5
//   --out          results folder, relative to the shell (default comparison-results);
//                  one that already has results is refused
//   --profiles     where the browser profiles and the files go, in a folder made for
//                  the run and removed after it; on a disk (default <out>)
//   --crash-at     share of the file parsed when the engine is crashed (default 0.5)
//   --key-ms       time between keys (default 100)
//   --memory-ms    time between memory samples, 0 for none (default 250)
//   --settle-ms    rest between ready and the open (default 1000)
//   --timeout-s    the longest a parse may take (default 300)
//   --retries      how often a round's builds run again when one is left out (default 2)
//   --no-build     serve the build that's there
//   --summary-only write summary.md again from the results in --out
//
// It writes <out>/run.json, <out>/<pass>/<engine>/<size>/<build>-run<N>.json,
// the runs it left out under <out>/rejected/, and <out>/summary.md. COMPARE_MACHINE names the
// machine in run.json (apps/bench/machines.md), COMPARE_MODE says how it was set, and
// COMPARE_COMMIT the commit.
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { cpus, readArgs, rotated, type Args } from './args.ts';
import { figuresOf, rejections } from './figures.ts';
import { logFile, requireDisk, SEED, warm } from './files.ts';
import { stoppedLabel } from 'compare/stopped';
import { sized, topicCode, type Script } from './loaded.ts';
import { COMPARE_DIST } from '../scripts/builds.ts';
import { PORTS } from '../src/remotes.ts';
import {
  BUILDS_OF,
  COMPARE_SHELL,
  runPage,
  SHELL,
  TYPED,
  VIEWPORT,
  type Build,
  type EngineName,
  type Measured,
  type Pass,
  type PassOptions,
} from './passes.ts';
import { policyOf, policyProblem, READERS, type Policies } from './policies.ts';
import { summarize, type Rejected, type Result } from './summary.ts';

const DIR = fileURLToPath(new URL('..', import.meta.url));

type Recorded = Result & { rejected?: string[]; attempt: number; order: number; raw: Measured };

const writeJson = (path: string, value: unknown): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

const answers = (url: string): Promise<boolean> =>
  fetch(url).then(
    () => true,
    () => false,
  );

/** Runs a server until the returned function is called. */
async function serve(url: string, command: string, args: string[]): Promise<() => Promise<void>> {
  if (await answers(url)) throw new Error(`something already answers at ${url}: stop it first`);
  const server: ChildProcess = spawn(command, args, {
    cwd: DIR,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const gone = new Promise<void>((done) => {
    server.once('exit', () => done());
  });
  const stop = async (): Promise<void> => {
    server.kill('SIGTERM');
    await gone;
  };
  for (let i = 0; i < 100; i += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one try at a time
    if (await answers(url)) return stop;
    if (server.exitCode !== null) break;
    // oxlint-disable-next-line no-await-in-loop -- one try at a time
    await sleep(200);
  }
  await stop();
  throw new Error(`the server at ${url} didn’t start`);
}

/** The three published builds and their remotes. */
const servePublished = () => serve(SHELL, 'node', ['scripts/serve.ts', 'preview']);
/** The comparison's own build, with the same policy; its remotes are the published ones. */
const serveCompare = () =>
  serve(COMPARE_SHELL, 'node_modules/.bin/vite', [
    'preview',
    '--configLoader',
    'runner',
    '--outDir',
    COMPARE_DIST,
    '--port',
    String(PORTS.devShell),
  ]);

/** The policy each page of the run is served with, the comparison's own build's too when it's used. */
const policies = async (readers: boolean): Promise<Policies> => ({
  '/': await policyOf(SHELL),
  '/native/': await policyOf(`${SHELL}native/`),
  '/native-workers/': await policyOf(`${SHELL}native-workers/`),
  ...(readers ? { [READERS]: await policyOf(COMPARE_SHELL) } : {}),
});

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: DIR, encoding: 'utf8' }).trim();

/** The commit measured. The bench machine's container is told (bench-run.sh): its image needs no git. */
const commit = (): string =>
  process.env['COMPARE_COMMIT'] ??
  git('rev-parse', 'HEAD') + (git('status', '--porcelain') === '' ? '' : ', with local changes');

const isoloopVersion = (): string => {
  const path = join(DIR, 'node_modules/@isoloop/host/package.json');
  const json: unknown = JSON.parse(readFileSync(path, 'utf8'));
  return json !== null && typeof json === 'object' && 'version' in json
    ? String(json.version)
    : 'unknown';
};

/** What run `r` is called on disk. */
const pathOf = (r: Pick<Result, 'pass' | 'engine' | 'build' | 'mib' | 'round'>): string =>
  join(r.pass, r.engine, `${r.mib}mib`, `${r.build.replace(':', '-')}-run${r.round}.json`);

const say = (r: Recorded): void => {
  const { parseMs } = r.figures;
  const what = r.stopped // the build's own stop, kept
    ? `stopped: ${r.error ?? ''}`
    : r.rejected
      ? `left out: ${r.rejected.join('; ')}`
      : `parse ${parseMs === undefined ? '–' : Math.round(parseMs)} ms`;
  console.log(`${r.pass} ${r.engine} ${r.mib} MiB, round ${r.round}, ${r.build}: ${what}`);
};

/** Runs one round's builds for a pass, a browser and a size, again when one of them is left out. */
async function runSet(
  set: { pass: Pass; engine: EngineName; mib: number; round: number; file: string },
  args: Args,
  options: PassOptions,
  out: string,
): Promise<void> {
  for (let attempt = 0; attempt <= args.retries; attempt += 1) {
    const runs: Recorded[] = [];
    for (const [order, build] of rotated(BUILDS_OF[set.pass], set.round).entries()) {
      // oxlint-disable-next-line no-await-in-loop -- one page at a time
      const raw = await runPage({ ...set, build }, options);
      const why = rejections(set.pass, raw);
      const { file: _file, ...rest } = set;
      const run: Recorded = {
        ...rest,
        build,
        order: order + 1,
        attempt: attempt + 1,
        stopped: raw.stopped,
        ...(raw.stage === undefined ? {} : { stage: raw.stage }),
        ...(raw.error === undefined ? {} : { error: raw.error }),
        figures: figuresOf(set.pass, raw),
        ...(why.length > 0 ? { rejected: why } : {}),
        raw,
      };
      say(run);
      runs.push(run);
    }
    const left = runs.some((r) => r.rejected);
    // A set with a run left out goes as a whole, so a round's builds always ran together.
    for (const r of runs)
      writeJson(
        left ? join(out, 'rejected', `try${attempt + 1}`, pathOf(r)) : join(out, pathOf(r)),
        r,
      );
    if (!left) return;
  }
}

function readResults(dir: string): Recorded[] {
  if (!existsSync(dir)) return [];
  return (
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => /-run\d+\.json$/.test(f))
      .toSorted()
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- files this runner wrote
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Recorded)
  );
}

function writeSummary(out: string): void {
  const passes = Object.keys(BUILDS_OF).flatMap((p) => readResults(join(out, p)));
  const rejected: Rejected[] = readResults(join(out, 'rejected')).flatMap((r) => {
    if (r.rejected) return [{ ...r, why: r.rejected }];
    // A stop is never dropped without a word, even when its round goes for another build's sake.
    return r.stopped ? [{ ...r, why: [`${stoppedLabel(r)}, left out with its round`] }] : [];
  });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a file this runner wrote
  const run = JSON.parse(readFileSync(join(out, 'run.json'), 'utf8')) as {
    args: { rounds: number };
  };
  writeFileSync(join(out, 'summary.md'), summarize(passes, rejected, run.args.rounds));
}

/** What each build's page loaded in one undisturbed run, and the code behind the topics, which the native pages load and never use. */
function writeLoaded(out: string): void {
  const runs = readResults(join(out, 'undisturbed'));
  const loaded: Partial<Record<Build, ReturnType<typeof sized>>> = {};
  const native: Script[] = [];
  for (const build of BUILDS_OF.undisturbed) {
    const scripts = runs.find((r) => r.build === build && r.raw.scripts)?.raw.scripts;
    if (!scripts) continue;
    loaded[build] = sized(scripts);
    if (build !== 'isoloop') native.push(...scripts);
  }
  if (native.length === 0) return;
  writeJson(join(out, 'loaded.json'), { loaded, topicCodeInNativePages: topicCode(native) });
}

async function main(): Promise<void> {
  const args = readArgs(process.argv.slice(2));
  const out = resolve(DIR, args.out);
  if (args.summaryOnly) {
    writeSummary(out);
    return;
  }
  if (existsSync(join(out, 'run.json')))
    throw new Error(`${args.out} has a run's results: give another --out, or remove them`);
  const parent = resolve(DIR, args.profiles ?? args.out);
  requireDisk(parent);
  if (args.build) {
    const built = spawnSync('pnpm', ['build'], { cwd: DIR, stdio: 'inherit' });
    if (built.status !== 0) throw new Error('the build failed');
  }
  const readers = args.passes.includes('readers');
  // Always built again: it takes a second, and an old one would be another commit's.
  if (readers && spawnSync('pnpm', ['build:compare'], { cwd: DIR, stdio: 'inherit' }).status !== 0)
    throw new Error('the comparison’s own build failed');
  const stops = [await servePublished()];
  // A folder of its own: the only one this run removes.
  const profiles = mkdtempSync(join(parent, 'editor-compare-'));
  try {
    if (readers) stops.push(await serveCompare());
    const options: PassOptions = {
      profiles,
      settleMs: args.settleMs,
      keyMs: args.keyMs,
      crashAt: args.crashAt,
      memoryMs: args.memoryMs,
      timeoutMs: args.timeoutMs,
    };
    const served = await policies(readers);
    const wrong = policyProblem(served);
    if (wrong) throw new Error(wrong);
    const { profiles: _where, ...recorded } = args;
    writeJson(join(out, 'run.json'), {
      date: new Date().toISOString(),
      commit: commit(),
      isoloop: isoloopVersion(),
      machine: process.env['COMPARE_MACHINE'] ?? 'unnamed',
      // `measured` only with the clocks fixed and the machine quiet (bench-run.sh).
      mode: process.env['COMPARE_MODE'] ?? 'local',
      cpus: cpus(),
      args: { ...recorded, out: undefined },
      seed: SEED,
      typed: TYPED,
      viewport: VIEWPORT,
      policies: served,
    });
    const sizes = [...new Set(args.passes.flatMap((p) => args.sizes[p]))];
    const files = new Map<number, string>();
    // oxlint-disable-next-line no-await-in-loop -- one file at a time
    for (const mib of sizes) files.set(mib, await logFile(join(profiles, 'files'), mib));
    for (let round = 1; round <= args.rounds; round += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one file at a time
      for (const file of files.values()) await warm(file);
      for (const pass of args.passes)
        for (const mib of args.sizes[pass])
          for (const engine of args.engines) {
            const file = files.get(mib);
            if (!file) throw new Error(`no file of ${mib} MiB`);
            // oxlint-disable-next-line no-await-in-loop -- one page at a time
            await runSet({ pass, engine, mib, round, file }, args, options, out);
          }
    }
    writeSummary(out);
    console.log(`written: ${join(args.out, 'summary.md')}`);
    writeLoaded(out);
  } finally {
    rmSync(profiles, { recursive: true, force: true, maxRetries: 5 });
    await Promise.all(stops.map((stop) => stop()));
  }
}

await main();
