// The JavaScript a page loads from each origin, and how much of it is there
// for the topics only. The native pages load the shared remotes, which carry
// the topic definitions (`editor-contracts`), and never publish or read a topic
// (the plan's decision 96). What the definitions bring along is counted here,
// from source maps of the same build: the `@isoloop/*` code, and Zod, which
// nothing in the editor uses but their schemas.
//
// The maps come from a second build of the remotes into a temporary folder.
// A file counts only when its code is the served file's: Rsbuild's file hashes
// change once it writes maps, so they're set aside, and nothing else is. The
// editor remote's build isn't the same each time: it splits the code into 17
// scripts, or into 18 with one for the bundler's runtime, and then the names
// and the preloads differ too. The code behind the topics has the same size in
// both. So both are built until they're alike, before the first page and not
// after the last.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { PORTS } from '../src/remotes.ts';

const EDITOR = fileURLToPath(new URL('../../', import.meta.url));

export type Origin = 'shell' | 'editor' | 'engine';
/** One script a page or its workers asked for. */
export interface Script {
  from: Origin;
  /** Its path on that origin. */
  path: string;
}
export interface SizedScript extends Script {
  bytes: number;
  /** Gzipped, as a server would send it. */
  gzipBytes: number;
}

/** The script a URL names, or undefined for anything else. */
export function scriptOf(url: string): Script | undefined {
  const { port, pathname } = new URL(url);
  if (!/\.m?js$/.test(pathname)) return undefined;
  for (const from of ['shell', 'editor', 'engine'] as const)
    if (port === String(PORTS[from])) return { from, path: pathname };
  return undefined;
}

const distOf = (from: Origin): string => join(EDITOR, from, 'dist');

/** Each script once, sized from the build's own files. */
export function sized(scripts: Iterable<Script>): SizedScript[] {
  const all = new Map([...scripts].map((s) => [`${s.from}${s.path}`, s]));
  return [...all.values()]
    .map((s) => {
      const body = readFileSync(join(distOf(s.from), s.path));
      return { from: s.from, path: s.path, bytes: body.length, gzipBytes: gzipSync(body).length };
    })
    .toSorted((a, b) => (a.from + a.path < b.from + b.path ? -1 : 1));
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** A segment of a source map's `mappings`, decoded: its numbers, still relative. */
export function decodeVlq(segment: string): number[] {
  const out: number[] = [];
  let value = 0;
  let shift = 0;
  for (const c of segment) {
    const digit = BASE64.indexOf(c);
    if (digit === -1) throw new Error(`not a source map segment: ${segment}`);
    value += (digit & 31) * 2 ** shift;
    if (digit & 32) {
      shift += 5;
      continue;
    }
    out.push(value & 1 ? -Math.floor(value / 2) : value / 2);
    value = 0;
    shift = 0;
  }
  return out;
}

export interface SourceMapJson {
  sources: (string | null)[];
  mappings: string;
}

/** How many bytes of `code` each source made; under `''` what no source did. */
export function bytesBySource(code: string, map: SourceMapJson): Map<string, number> {
  const out = new Map<string, number>();
  const add = (source: string, text: string): void => {
    if (text) out.set(source, (out.get(source) ?? 0) + Buffer.byteLength(text));
  };
  const rows = map.mappings.split(';');
  let source = 0;
  for (const [i, line] of code.split('\n').entries()) {
    let column = 0;
    let from = 0;
    let owner = '';
    for (const segment of (rows[i] ?? '').split(',').filter(Boolean)) {
      const [step = 0, toSource] = decodeVlq(segment);
      column += step;
      add(owner, line.slice(from, column));
      from = column;
      if (toSource === undefined) owner = '';
      else {
        source += toSource;
        owner = map.sources[source] ?? '';
      }
    }
    add(owner, line.slice(from));
  }
  return out;
}

/** The package a source file is from, when the page has it for the topics only: `@isoloop/*` or `zod`. */
export const packageOf = (source: string): string | undefined =>
  // The last one: a pnpm path names the packages above it too.
  [...source.matchAll(/node_modules\/(@isoloop\/[^/]+|zod)\//g)].at(-1)?.[1];

/** A remote's script, and how many of its bytes each package behind the topics made. */
export interface TopicCode extends Script {
  bytes: number;
  byPackage: Record<string, number>;
  /**
   * The bundler gives no source map for it: a file the federation plugin
   * generates. It has no source, so nothing in it is counted.
   */
  unmapped?: true;
}

const withoutMapComment = (code: string): string =>
  code.replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '').trimEnd();

/** Rsbuild's content hashes, in a file's name and in the code that names it. */
export const withoutHashes = (text: string): string => text.replace(/\b[0-9a-f]{10}\b/g, '#');

type Remote = 'editor' | 'engine';
const REMOTES: readonly Remote[] = ['editor', 'engine'];

/**
 * Runs a program to its end. Not `spawnSync`: a signal to this process has to
 * reach its cleanup meanwhile. The program and what it starts are a group of
 * their own, which ends with this process.
 */
export const runToEnd = (command: string, args: string[], cwd: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const program = spawn(command, args, {
      cwd,
      detached: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const end = (): void => {
      try {
        if (program.pid !== undefined) process.kill(-program.pid, 'SIGKILL');
      } catch {
        // It ended meanwhile.
      }
    };
    process.once('exit', end);
    let errors = '';
    program.stderr.setEncoding('utf8').on('data', (text: string) => {
      errors += text;
    });
    program.once('error', reject);
    program.once('close', (code) => {
      process.off('exit', end);
      if (code === 0) resolve();
      else reject(new Error(errors));
    });
  });

const build = async (args: string[], remote: Remote): Promise<void> => {
  try {
    await runToEnd('pnpm', ['exec', ...args], join(EDITOR, remote));
  } catch (e) {
    throw new Error(`the ${remote} remote’s build failed`, { cause: e });
  }
};

/** A script in the folder `root` by its path, whatever hashes its name has. */
const scriptIn = (root: string, path: string): string | undefined =>
  readdirSync(root, { recursive: true, encoding: 'utf8' }).find(
    (f) => withoutHashes(`/${f}`) === withoutHashes(path),
  );

const codeOf = (file: string): string => withoutMapComment(readFileSync(file, 'utf8'));

/** Whether every script of the build in `served` is in `mapped` too, with the same code. */
export const sameScripts = (served: string, mapped: string): boolean =>
  readdirSync(served, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.m?js$/.test(f))
    .every((f) => {
      const built = scriptIn(mapped, `/${f}`);
      return (
        built !== undefined &&
        withoutHashes(codeOf(join(mapped, built))) === withoutHashes(codeOf(join(served, f)))
      );
    });

/** How often the remotes are built for a build with source maps like the served one. */
const TRIES = 20;

/**
 * Builds the remotes again, with source maps, into `into`, until their code is
 * the served files'. With `again`, the served remotes are built again too
 * before each further try: a build that isn't the common one is soon replaced.
 */
export async function buildMaps(
  into: string,
  again: boolean,
  // For tests: real builds take a second each.
  by = {
    build,
    same: () => REMOTES.every((from) => sameScripts(distOf(from), join(into, from))),
  },
): Promise<void> {
  const vite = ['vite', 'build', '--configLoader', 'runner', '--emptyOutDir'];
  const rsbuild = ['rsbuild', 'build'];
  for (let i = 1; ; i += 1) {
    /* oxlint-disable no-await-in-loop -- one build at a time */
    await by.build([...vite, '--sourcemap', 'hidden', '--outDir', join(into, 'editor')], 'editor');
    await by.build([...rsbuild, '--source-map', '--dist-path', join(into, 'engine')], 'engine');
    if (by.same()) return;
    if (i === TRIES)
      throw new Error(
        `the build with source maps isn’t the served one, in ${TRIES} tries${again ? '' : ': the served build may be of other sources, so run without --no-build'}`,
      );
    if (!again) continue;
    await by.build(vite, 'editor');
    await by.build(rsbuild, 'engine');
    /* oxlint-enable no-await-in-loop */
  }
}

/** The code behind the topics in the remotes' scripts among `scripts`, from the maps in `maps` (`buildMaps`). */
export function topicCode(scripts: Iterable<Script>, maps: string): TopicCode[] {
  const out: TopicCode[] = [];
  for (const { from, path } of sized(scripts)) {
    if (from === 'shell') continue;
    const root = join(maps, from);
    const built = scriptIn(root, path);
    if (!built) throw new Error(`the build with source maps has no ${from}${path}`);
    const code = codeOf(join(root, built));
    const served = codeOf(join(distOf(from), path));
    if (withoutHashes(code) !== withoutHashes(served))
      throw new Error(`${from}${path} isn't the served file: build again, then retry`);
    const bytes = Buffer.byteLength(served);
    const mapFile = join(root, `${built}.map`);
    if (!existsSync(mapFile)) {
      out.push({ from, path, bytes, byPackage: {}, unmapped: true });
      continue;
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the bundler's own map, just built
    const map = JSON.parse(readFileSync(mapFile, 'utf8')) as SourceMapJson;
    const byPackage: Record<string, number> = {};
    for (const [source, n] of bytesBySource(code, map)) {
      const pkg = packageOf(source);
      if (pkg) byPackage[pkg] = (byPackage[pkg] ?? 0) + n;
    }
    out.push({ from, path, bytes, byPackage });
  }
  return out;
}
