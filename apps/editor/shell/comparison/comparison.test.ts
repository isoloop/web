import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { compileQuery } from '../../editor/src/query/compile.ts';
import { PORTS } from '../src/remotes.ts';
import { readArgs, rotated } from './args.ts';
import { notADisk } from './files.ts';
import {
  buildMaps,
  bytesBySource,
  decodeVlq,
  packageOf,
  sameScripts,
  scriptOf,
  withoutHashes,
} from './loaded.ts';
import { DISAGREE } from './figures.ts';
import { hwmKb, sampleMemory } from './memory.ts';
import { countsBetween, PRELUDE } from './messages.ts';
import { BUILDS_OF, keyAt, keyDue, plainError, TYPED } from './passes.ts';
import { differences, summarize, type Asked, type Rejected, type Result } from './summary.ts';

/** The query box's text after each of the first `n` keys. */
const texts = (n: number): string[] => {
  let text = '';
  return Array.from({ length: n }, (_, i) => {
    const key = keyAt(i);
    text = key === 'Backspace' ? text.slice(0, -1) : text + key;
    return text;
  });
};

describe('the typed text', () => {
  it('is never a valid query, so nothing typed is published', () => {
    for (const text of new Set(texts(200))) expect(compileQuery(text).ok, text).toBe(false);
  });
  it('goes back to one letter and comes again, never empty', () => {
    const all = texts(200);
    expect(all).toContain(TYPED);
    expect(Math.min(...all.map((t) => t.length))).toBe(1);
    expect(all.every((t) => TYPED.startsWith(t))).toBe(true);
    expect(all.every((t, i) => t !== all[i + 1])).toBe(true);
  });
  it('lands all over a 60 Hz frame', () => {
    const frame = 1_000 / 60;
    const parts = new Set(
      Array.from({ length: 40 }, (_, n) => Math.floor(((keyDue(n, 100) % frame) / frame) * 8)),
    );
    expect(parts.size).toBe(8);
  });
});

describe('rotated', () => {
  it('gives every build every place once in as many rounds as there are builds', () => {
    for (const builds of Object.values(BUILDS_OF)) {
      const rounds = builds.map((_, i) => rotated(builds, i + 1));
      for (const place of builds.keys())
        expect(new Set(rounds.map((r) => r[place])).size).toBe(builds.length);
    }
  });
  it('starts each round one build further along', () => {
    expect([1, 2, 3, 4].map((r) => rotated(['a', 'b', 'c'], r).join(''))).toEqual([
      'abc',
      'bca',
      'cab',
      'abc',
    ]);
  });
});

describe('readArgs', () => {
  it('takes sizes for every pass, and for one', () => {
    const { sizes } = readArgs(['--sizes', '1,10', '--sizes', 'typing=60']);
    expect(sizes.typing).toEqual([60]);
    expect(sizes.scroll).toEqual([1, 10]);
  });
  it('wants the sizes of a pass that acts during a parse', () => {
    expect(() => readArgs(['--passes', 'typing'])).toThrow('--sizes typing=');
    expect(readArgs(['--passes', 'undisturbed']).sizes.undisturbed).toEqual([1, 10, 60, 200]);
  });
  it('takes only the generator’s sizes for the files pass, and says which they are', () => {
    expect(() => readArgs(['--passes', 'files', '--sizes', '60,100'])).toThrow(
      'which offers 1, 10, 60, 200 MiB, not 100',
    );
    expect(readArgs(['--sizes', '100', '--sizes', 'files=60']).sizes.files).toEqual([60]);
    expect(readArgs(['--passes', 'typing', '--sizes', '100']).sizes.typing).toEqual([100]);
  });
  it('takes whole numbers of rounds and tries only', () => {
    expect(() => readArgs(['--sizes', '60', '--rounds', '1.5'])).toThrow('--rounds: not a whole');
    expect(() => readArgs(['--sizes', '60', '--retries', '0.5'])).toThrow('--retries: not a whole');
    expect(readArgs(['--sizes', '60', '--rounds', '3']).rounds).toBe(3);
  });
  it('refuses what it doesn’t know', () => {
    expect(() => readArgs(['--passes', 'nap'])).toThrow('nap');
    expect(() => readArgs(['--engines', 'webkit'])).toThrow('webkit');
    expect(() => readArgs(['--sizes', 'x'])).toThrow('not a size');
  });
});

describe('the code a page loads', () => {
  it('knows a script by its origin', () => {
    expect(scriptOf(`http://localhost:${PORTS.engine}/remoteEntry.js`)).toEqual({
      from: 'engine',
      path: '/remoteEntry.js',
    });
    expect(scriptOf(`http://localhost:${PORTS.shell}/page.css`)).toBeUndefined();
    expect(scriptOf('http://localhost:1/x.js')).toBeUndefined();
  });
  it('decodes a source map’s numbers', () => {
    expect(decodeVlq('AAgBC')).toEqual([0, 0, 16, 1]);
    expect(decodeVlq('D')).toEqual([-1]);
  });
  it('gives each source its bytes, and the rest to none', () => {
    // 2 characters of no source, 3 of a, 4 of b; then a line of b.
    const map = { sources: ['a', 'b'], mappings: 'EAAA,GCAA;AAAA' };
    expect(Object.fromEntries(bytesBySource('xxaaabbbb\nbé', map))).toEqual({ '': 2, a: 3, b: 7 });
  });
  it('names the package behind the topics a path is in', () => {
    const at = '../node_modules/.pnpm/@isoloop+bus@1_x/node_modules/@isoloop/bus/dist/index.js';
    expect(packageOf(at)).toBe('@isoloop/bus');
    expect(packageOf('../node_modules/zod/v4/core/core.js')).toBe('zod');
    expect(packageOf('../node_modules/preact/dist/preact.mjs')).toBeUndefined();
    expect(packageOf('../src/remote/Editor.tsx')).toBeUndefined();
  });
  it('sets aside a bundler’s hashes and nothing else', () => {
    expect(withoutHashes('/js/1.b19e543789.js')).toBe('/js/1.#.js');
    expect(withoutHashes('const a=1')).toBe('const a=1');
  });
  it('tells a build with source maps from one with other code', () => {
    const dir = mkdtempSync(join(tmpdir(), 'loaded-'));
    const put = (path: string, text: string): void => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    const same = (): boolean => sameScripts(join(dir, 'served'), join(dir, 'maps'));
    try {
      put('served/js/1.b19e543789.js', 'import "./2.aaaaaaaaaa.js";a()');
      put('served/index.html', 'not a script');
      put(
        'maps/js/1.c19e543789.js',
        'import "./2.bbbbbbbbbb.js";a()\n//# sourceMappingURL=1.js.map',
      );
      expect(same()).toBe(true);
      put('served/js/x-op1.js', 'a()');
      expect(same(), 'a file is missing').toBe(false);
      put('maps/js/x-op1.js', 'b()');
      expect(same(), 'other names in the code').toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('builds both again until they’re alike, and gives up in the end', async () => {
    let calls: string[] = [];
    /** Alike once the maps were built `right` times. */
    const by = (right: number) => {
      calls = [];
      return {
        build: async (args: string[], remote: string) => {
          const maps = args.some((x) => x.startsWith('/into/'));
          calls.push(`${remote}${maps ? ' maps' : ''}`);
        },
        same: () => calls.filter((c) => c === 'engine maps').length === right,
      };
    };
    const maps = ['editor maps', 'engine maps'];
    await buildMaps('/into', true, by(1));
    expect(calls).toEqual(maps);
    await buildMaps('/into', true, by(3));
    const served = ['editor', 'engine'];
    expect(calls).toEqual([...maps, ...served, ...maps, ...served, ...maps]);
    await buildMaps('/into', false, by(2));
    expect(calls).toEqual([...maps, ...maps]);
    await expect(buildMaps('/into', false, by(99))).rejects.toThrow('run without --no-build');
    await expect(buildMaps('/into', true, by(99))).rejects.toThrow(/in 20 tries$/);
  });
});

/** What reached a topic's reader. */
const stats = (messages: number, values: number, missed: number) => ({
  messages,
  values,
  missed,
});

describe('small readers', () => {
  it('reads the kernel’s peak, and tells a disk from memory', () => {
    expect(hwmKb('VmPeak:\t 9 kB\nVmHWM:\t  2048 kB\n')).toBe(2_048);
    expect(hwmKb('')).toBeNull();
    expect(notADisk(0x0102_1994)).toBe('tmpfs');
    expect(notADisk(0xef53)).toBeUndefined();
  });
  it('subtracts message counts, the topic’s own included', () => {
    expect(
      countsBetween(
        { total: 3, byType: { a: 3 }, stats: stats(1, 1, 0) },
        { total: 9, byType: { a: 3, b: 6 }, stats: stats(4, 40, 2) },
      ),
    ).toEqual({ total: 6, byType: { b: 6 }, stats: stats(3, 39, 2) });
  });
  it('keeps local paths out of recorded errors', () => {
    expect(plainError(new Error('no file at /home/me/some/place.js\nstack'))).toBe(
      'no file at <path>',
    );
  });
});

/** A run that was to have these rounds, and no pass, browser or size without a result unless `more` says so. */
const asked = (rounds: number, more: Partial<Asked> = {}): Asked => ({
  rounds,
  passes: [],
  engines: [],
  sizes: { undisturbed: [], typing: [], scroll: [], crash: [], readers: [], files: [] },
  ...more,
});

const run = (
  build: Result['build'],
  round: number,
  figures: Result['figures'],
  stopped = false,
): Result => ({
  pass: 'undisturbed',
  engine: 'chromium',
  mib: 10,
  build,
  round,
  figures,
  stopped,
});

/** A thread of its own, with the script in front, twice over as in a thread with two scripts. */
const thread = () => {
  const sent: unknown[] = [];
  class MessagePort {
    postMessage(m: unknown): void {
      sent.push(m);
    }
  }
  const scope = createContext({ MessagePort });
  runInContext(PRELUDE + PRELUDE, scope);
  const post = (t: string, p: unknown): void => new MessagePort().postMessage({ t, p });
  const counts = (): unknown =>
    JSON.parse(String(runInContext('JSON.stringify(compareCounts)', scope)));
  return { sent, post, counts, port: new MessagePort() };
};

describe('the counting script', () => {
  it('counts each message once, passes it on, and tells the topic’s readers apart', () => {
    const { sent, post, port, counts } = thread();
    const topic = 'parse.stats.v1';
    post('deliver', { topic, records: [{}, {}], seq: 1 });
    // The library's gaps name the first and the last record missed.
    post('deliver', { topic, records: [{}], gap: { from: 5, to: 7 }, seq: 2 });
    post('view', { topic, vseq: 1, values: [[null, 1]] });
    post('deliver', { topic: 'parse.errors.v1', records: [{}, {}, {}], seq: 1 });
    port.postMessage('not the bus’s');
    expect(sent).toHaveLength(5);
    expect(counts()).toEqual({
      total: 5,
      byType: { deliver: 3, view: 1, other: 1 },
      stats: { messages: 3, values: 4, missed: 3 },
    });
  });
});

const reader = (build: Result['build'], round: number, figures: Result['figures']): Result =>
  Object.assign(run(build, round, figures), { pass: 'readers' as const });

const read = (round: number, two: number, three: number): Result => ({
  ...run('isoloop', round, { 'readFrames:2': two, 'readFrames:3': three }),
  pass: 'scroll',
});

describe('summarize', () => {
  it('gives medians, and differences within each round', () => {
    const text = summarize(
      [
        run('native', 1, { parseMs: 100 }),
        run('isoloop', 1, { parseMs: 120 }),
        run('native', 2, { parseMs: 300 }),
        run('isoloop', 2, { parseMs: 310 }),
      ],
      [],
      asked(2),
    );
    expect(text).toContain('chromium, 10 MiB, 2 rounds');
    expect(text).toContain('| 200 (100 to 300) | – | 215 (120 to 310) | +15 (+10 to +20) | – |');
  });
  it('pairs a round’s own figures, whatever order they ran in, and skips a round without both', () => {
    const native = [run('native', 2, { parseMs: 50 }), run('native', 1, { parseMs: 10 })];
    const isoloop = [run('isoloop', 1, { parseMs: 11 }), run('isoloop', 3, { parseMs: 99 })];
    expect(differences(native, isoloop, 'parseMs')).toEqual([1]);
    expect(differences(native, isoloop, 'peakMb')).toEqual([]);
  });
  it('gives the median of the differences, not the difference of the medians', () => {
    // Medians: 2 and 5, 3 apart. In the same round: 9, -1 and -1.
    const native = [1, 2, 6].map((parseMs, i) => run('native', i + 1, { parseMs }));
    const isoloop = [10, 1, 5].map((parseMs, i) => run('isoloop', i + 1, { parseMs }));
    expect(summarize([...native, ...isoloop], [], asked(3))).toContain(
      '| 2 (1 to 6) | – | 5 (1 to 10) | -1 (-1 to +9) | – |',
    );
  });
  it('keeps browsers and sizes apart', () => {
    const text = summarize(
      [
        run('isoloop', 1, { parseMs: 10 }),
        { ...run('isoloop', 1, { parseMs: 30 }), engine: 'firefox' },
        { ...run('isoloop', 1, { parseMs: 70 }), mib: 60 },
      ],
      [],
      asked(1),
    );
    for (const ms of [10, 30, 70]) expect(text).toContain(`| – | – | ${ms} | – | – |`);
  });
  it('says which pages stopped and which runs were left out', () => {
    const text = summarize(
      [
        { ...run('native', 1, {}, true), stage: 'parse', error: 'no reply' },
        run('isoloop', 1, { parseMs: 1 }),
      ],
      [
        {
          pass: 'typing',
          engine: 'firefox',
          build: 'isoloop',
          mib: 60,
          round: 2,
          attempt: 3,
          why: ['a plan was published'],
        },
      ],
      asked(1),
    );
    expect(text).toContain('page stopped during parse (no reply)');
    expect(text).toContain(
      '- typing, firefox, 60 MiB, Isoloop, round 2, try 3: a plan was published',
    );
    expect(text).toContain(
      '### firefox, 60 MiB, 0 of 1 rounds\n\nNo round was kept: see “Runs left out”.',
    );
  });
  it('says by each figure how many rounds it holds, when they’re fewer than asked', () => {
    const native = [1, 2, 3].map((n) => run('native', n, { parseMs: 100 }));
    const isoloop = [run('isoloop', 1, { parseMs: 90 }), run('isoloop', 2, {}, true)];
    const text = summarize([...native, ...isoloop], [], asked(4));
    expect(text).toContain('### chromium, 10 MiB, 3 of 4 rounds');
    expect(text).toContain('| 100, 3 of 4 | – | 90, 1 of 4 | -10, 1 of 4 | – |');
    const gone = summarize(
      [run('native', 1, { parseMs: 5 }), run('isoloop', 1, {}, true)],
      [],
      asked(2),
    );
    expect(gone).toContain('| 5, 1 of 2 | – | stopped, 1 of 2 | – | – |');
  });
  describe('for the two readers', () => {
    const out = (attempt: number, why: string): Rejected => ({
      ...reader('isoloop:topic', 1, {}),
      attempt,
      why: [why],
    });
    const kept = [reader('isoloop:watch', 1, { received: 5 })];
    it('counts the tries left out because the sources disagreed, and only those', () => {
      const text = summarize(
        kept,
        [
          out(1, `${DISAGREE} 38 values and the counting script 37`),
          { ...out(1, `${DISAGREE} 3 values and the counting script 7`), build: 'isoloop:watch' },
          out(2, 'a plan was published'),
          out(3, `${DISAGREE} 38 values and the counting script 37`),
        ],
        asked(1),
      );
      expect(text).toContain('the feed and the counting script disagreed: 2.');
      expect(summarize(kept, [], asked(1))).toContain('the counting script disagreed: 0.');
    });
    it('takes a message type nobody posted in a round as 0', () => {
      const text = summarize(
        [reader('isoloop:watch', 1, { 'message:view': 4 }), reader('isoloop:watch', 2, {})],
        [],
        asked(2),
      );
      expect(text).toContain('| … of type `view` | 2 (0 to 4) | – | – |');
    });
  });
  it('names what was asked for and has no page', () => {
    const { sizes } = asked(1);
    const all = asked(5, {
      passes: ['undisturbed', 'scroll'],
      engines: ['chromium', 'firefox'],
      sizes: { ...sizes, undisturbed: [10], scroll: [60, 200], typing: [1] },
    });
    const text = summarize([run('isoloop', 1, { parseMs: 7 })], [], all);
    expect(text).toContain('### chromium, 10 MiB, 1 of 5 rounds');
    expect(text).toContain('### firefox, 10 MiB, 0 of 5 rounds\n\nNo page was measured.');
    for (const engine of ['chromium', 'firefox'])
      for (const mib of [60, 200])
        expect(text).toContain(`### ${engine}, ${mib} MiB, 0 of 5 rounds\n\nNo page was measured.`);
    expect(text).not.toContain('Typing during the parse');
  });
  it('adds up the frames of all rounds’ page reads, and gives their shares', () => {
    const text = summarize([read(1, 10, 0), read(2, 5, 5)], [], asked(2));
    expect(text).toContain('| Isoloop | 20 | 75% | 25% | 0% | 0% |');
    expect(text).not.toContain('| Native | 0');
  });
  it('says there were too few samples', () => {
    const text = summarize(
      [{ ...run('isoloop', 1, { keyPaintedSamples: 4 }), pass: 'typing' }],
      [],
      asked(1),
    );
    expect(text).toContain('too few');
  });
  it('says so for a sampled peak of memory, beside the kernel’s', () => {
    const text = summarize([run('isoloop', 1, { memorySamples: 5, hwmMb: 278 })], [], asked(1));
    expect(text).toMatch(/\| Peak memory, sampled \(PSS\), MB \|.*too few/);
    expect(text).toMatch(/\| Peak memory, the kernel’s \(RSS\), MB \|.*278/);
  });
});

describe.skipIf(process.platform !== 'linux')('sampleMemory', () => {
  it('reads the processes it’s given', () => {
    expect(sampleMemory([], 1_000)()).toMatchObject({ startMb: 0, peakMb: 0 });
    const own = sampleMemory([process.pid], 1_000)();
    expect(own.startMb).toBeGreaterThan(1);
    expect(own.peakMb).toBeGreaterThanOrEqual(own.startMb ?? Infinity);
  });
});
