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
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { cpus, readArgs } from './args.ts';
import { forSummary } from './figures.ts';
import { logFile, requireDisk, SEED, warm } from './files.ts';
import { stoppedLabel } from 'compare/stopped';
import { Cleanup, removeFolder } from './cleanup.ts';
import { buildMaps, sized, topicCode, type Script } from './loaded.ts';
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
  type PassOptions,
} from './passes.ts';
import { servedPolicies } from './policies.ts';
import { runSet, type Recorded, type Store } from './rounds.ts';
import { summarize, type Asked, type Rejected } from './summary.ts';

const DIR = fileURLToPath(new URL('..', import.meta.url));

const writeJson = (path: string, value: unknown): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

const answers = (url: string): Promise<boolean> =>
  fetch(url).then(
    () => true,
    () => false,
  );

const cleanup = new Cleanup();

/** Runs a server until the cleanup. What it gives settles when the server has ended. */
async function serve(
  url: string,
  command: string,
  args: string[],
): Promise<{ gone: Promise<void> }> {
  if (await answers(url)) throw new Error(`something already answers at ${url}: stop it first`);
  const server: ChildProcess = spawn(command, args, {
    cwd: DIR,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const gone = new Promise<void>((done) => {
    server.once('exit', () => done());
  });
  cleanup.add(() => void server.kill('SIGTERM'));
  for (let i = 0; i < 100; i += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one try at a time
    if (await answers(url)) return { gone };
    if (server.exitCode !== null) break;
    // oxlint-disable-next-line no-await-in-loop -- one try at a time
    await sleep(200);
  }
  throw new Error(`the server at ${url} didn’t start`);
}

/** The three published builds and their remotes. */
const servePublished = () => serve(SHELL, 'node', ['scripts/serve.ts', 'preview']);
/** The comparison's own build, with the same policy; its remotes are the published ones. */
const serveCompare = () =>
  serve(COMPARE_SHELL, 'node_modules/.bin/vite', [
    'preview',
    // The published builds' preview, of the same project, is already running.
    '--bypass-lock',
    '--configLoader',
    'runner',
    '--outDir',
    COMPARE_DIST,
    '--port',
    String(PORTS.devShell),
  ]);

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

const say = (r: Recorded): void => {
  const { parseMs } = r.figures;
  const what = r.stopped // the build's own stop, kept
    ? `stopped: ${r.error ?? ''}`
    : r.rejected
      ? `left out: ${r.rejected.join('; ')}`
      : `parse ${parseMs === undefined ? '–' : Math.round(parseMs)} ms`;
  console.log(`${r.pass} ${r.engine} ${r.mib} MiB, round ${r.round}, ${r.build}: ${what}`);
};

/** The runs in `dir`. A file cut off halfway, as a full disk can leave, goes to `unreadable` instead. */
function readResults(dir: string, unreadable: string[] = []): Recorded[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => /-run\d+\.json$/.test(f))
    .toSorted()
    .flatMap((f) => {
      try {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- files this runner wrote
        const r = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Recorded;
        return [{ ...r, figures: forSummary(r.pass, r.figures, r.raw) }];
      } catch {
        unreadable.push(join(dir, f));
        return [];
      }
    });
}

/** Writes summary.md from the results so far. */
function writeSummary(out: string): void {
  const unreadable: string[] = [];
  const passes = Object.keys(BUILDS_OF).flatMap((p) => readResults(join(out, p), unreadable));
  const rejected: Rejected[] = readResults(join(out, 'rejected'), unreadable).flatMap((r) => {
    if (r.rejected) return [{ ...r, why: r.rejected }];
    // A stop is never dropped without a word, even when its round goes for another build's sake.
    return r.stopped ? [{ ...r, why: [`${stoppedLabel(r)}, left out with its round`] }] : [];
  });
  // Pages of a round that was under way when the run was cut short.
  for (const r of readResults(join(out, 'unfinished'), unreadable)) {
    const what = r.rejected ?? [r.stopped ? stoppedLabel(r) : 'measured'];
    rejected.push({ ...r, why: [...what, 'its round never finished'] });
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a file this runner wrote
  const run = JSON.parse(readFileSync(join(out, 'run.json'), 'utf8')) as {
    args: Asked;
  };
  let text = summarize(passes, rejected, run.args);
  if (unreadable.length > 0) {
    const files = unreadable.map((f) => `- \`${relative(out, f)}\``).join('\n');
    text = `${text.trimEnd()}\n\n## Files that can’t be read\n\nNo figure has them.\n\n${files}\n`;
    console.error(`skipped, can’t be read:\n${files}`);
  }
  writeFileSync(join(out, 'summary.md'), text);
}

/** What each build's page loaded in one undisturbed run, and the code behind the topics: the native pages load it and build the schemas with it, but never publish or read a topic. */
function writeLoaded(out: string, maps: string): void {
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
  writeJson(join(out, 'loaded.json'), { loaded, topicCodeInNativePages: topicCode(native, maps) });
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
  // The summary last, once nothing runs any more.
  cleanup.add(() => {
    if (existsSync(join(out, 'run.json'))) writeSummary(out);
  });
  cleanup.onSignals();
  const servers: { gone: Promise<void> }[] = [];
  // A folder of its own: the only one this run removes.
  const profiles = mkdtempSync(join(parent, 'editor-compare-'));
  cleanup.add(() => removeFolder(profiles));
  // For loaded.json, from the pages of this pass.
  const maps = args.passes.includes('undisturbed') ? join(profiles, 'maps') : undefined;
  try {
    // Before the servers: it may build what they serve again.
    if (maps !== undefined) await buildMaps(maps, args.build);
    servers.push(await servePublished());
    if (readers) servers.push(await serveCompare());
    const options: PassOptions = {
      profiles,
      settleMs: args.settleMs,
      keyMs: args.keyMs,
      crashAt: args.crashAt,
      memoryMs: args.memoryMs,
      timeoutMs: args.timeoutMs,
      answerMs: 10_000,
      closeMs: 30_000,
    };
    const served = await servedPolicies(SHELL, readers ? COMPARE_SHELL : undefined);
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
    const store: Store = {
      write: (path, r) => {
        say(r);
        writeJson(join(out, path), r);
      },
      move: (from, to) => {
        mkdirSync(dirname(join(out, to)), { recursive: true });
        renameSync(join(out, from), join(out, to));
      },
    };
    for (let round = 1; round <= args.rounds; round += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one file at a time
      for (const file of files.values()) await warm(file);
      for (const pass of args.passes)
        for (const mib of args.sizes[pass])
          for (const engine of args.engines) {
            const file = files.get(mib);
            if (!file) throw new Error(`no file of ${mib} MiB`);
            // oxlint-disable-next-line no-await-in-loop -- one page at a time
            await runSet(
              { pass, engine, mib, round, file },
              args.retries,
              (run) => runPage(run, options),
              store,
            );
            // Between two rounds' pages, so a run cut short has one too.
            writeSummary(out);
          }
    }
    console.log(`written: ${join(args.out, 'summary.md')}`);
    if (maps !== undefined) writeLoaded(out, maps);
  } finally {
    cleanup.run();
    // So the ports are free again; not for ever, if one doesn't end.
    await Promise.race([Promise.all(servers.map((server) => server.gone)), sleep(10_000)]);
  }
}

await main();
// Nothing left behind by a browser may keep the run, and the bench machine's settings, going.
process.exit();
