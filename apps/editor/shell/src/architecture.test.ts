// The editor's diagrams (../../architecture/*.json, rendered with Archify) show what runs on
// which thread in each build, and how the Isoloop build starts. This checks
// what the code can confirm (decisions 20 and 99): each build diagram's
// threads, pools and workers against the table the shell starts them from
// (src/threads.ts), the start-up's spawns against the parts' manifests,
// and every citation's anchor. It doesn't check layout, wording or arrows.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { citations, problemOf } from '../scripts/anchors.ts';
import { manifestOf, PARTS } from './parts.ts';
import { THREADS, threadsOf, type Build } from './threads.ts';

type Labelled = { id?: string; label?: string; sublabel?: string; note?: string };
type Diagram = {
  components?: Labelled[];
  boundaries?: Labelled[];
  messages?: Labelled[];
};

const dir = new URL('../../architecture/', import.meta.url);
const BUILDS = ['isoloop', 'native', 'native-workers'] as const satisfies Build[];
const NAMES = [...BUILDS, 'start-up'] as const;

const read = (name: string): Diagram =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the diagram's JSON, checked below
  JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')) as Diagram;

const labels = (items: Labelled[] | undefined): string[] =>
  (items ?? []).flatMap((x) => (x.label === undefined ? [] : [x.label]));

/** The same members, in any order, and no duplicates. */
const sameMembers = (actual: readonly string[], expected: readonly string[]): void => {
  expect(actual).toHaveLength(expected.length);
  expect(new Set(actual)).toEqual(new Set(expected));
};

/** Threads the diagram's boxes add up to, leaving out the main thread and the bus worker. */
const boxThreads = (d: Diagram): number =>
  labels(d.boundaries)
    .filter((l) => !/^(Main thread|Bus worker)/.test(l))
    .reduce((n, l) => n + Number(/(\d+) threads?/.exec(l)?.[1] ?? 0), 0);

/** The names of the boxes whose label starts with `kind`, as `Pool engine · 1 thread`. */
const named = (d: Diagram, kind: string): string[] =>
  labels(d.boundaries).flatMap((l) => {
    const m = new RegExp(`^${kind} (\\S+) · 1 thread`).exec(l);
    return m?.[1] === undefined ? [] : [m[1]];
  });

/** Isolates the cards add up to. */
const isolates = (d: Diagram): number =>
  (d.components ?? []).reduce(
    (n, c) => n + Number(/^(\d+) isolates?$/.exec(c.sublabel ?? '')?.[1] ?? 0),
    0,
  );

describe('editor diagrams', () => {
  it('has exactly the four diagrams, each with its rendered page', () => {
    const json = readdirSync(dir).filter((f) => f.endsWith('.json'));
    sameMembers(
      json.map((f) => f.replace(/\.json$/, '')),
      NAMES,
    );
    for (const name of NAMES) expect(existsSync(new URL(`${name}.html`, dir))).toBe(true);
  });

  // In SVG, <link> isn't a void element: one inside an <svg> becomes the parent
  // of everything after it, and none of that is drawn (externalize.mjs).
  it('keeps every <link> out of the <svg> it would swallow', () => {
    for (const name of NAMES) {
      const html = readFileSync(new URL(`${name}.html`, dir), 'utf8');
      for (const [svg] of html.matchAll(/<svg[\s>][\s\S]*?<\/svg>/g))
        expect(svg, `${name}.html has a <link> inside an <svg>`).not.toMatch(/<link[\s>]/);
    }
  });

  // The viewer's Export reads the fonts as text from #archify-fonts, and gives
  // no file without it (#497). A script the pages share fills that data block
  // (externalize.mjs). The same test is in isoloop/isoloop's docs/diagrams.
  it.each(NAMES)('%s: Export finds the fonts the page links', (name) => {
    const html = readFileSync(new URL(`${name}.html`, dir), 'utf8');
    expect(html).not.toMatch(/<style[\s>]/);
    expect(html.match(/<[^>]*\bid="archify-fonts"[^>]*>/g)).toEqual([
      '<script type="text/plain" id="archify-fonts">',
    ]);

    const filled = { textContent: '' };
    const page = { getElementById: (id: string) => (id === 'archify-fonts' ? filled : null) };
    const scripts = [...html.matchAll(/<script src="\.\/(viewer-[0-9a-f]{10}\.js)" defer>/g)];
    expect(scripts).toHaveLength(1);
    runInNewContext(readFileSync(new URL(scripts[0]?.[1] ?? '', dir), 'utf8'), { document: page });

    const linked = [...html.matchAll(/href="\.\/(viewer-[0-9a-f]{10}\.css)"/g)]
      .map((m) => readFileSync(new URL(m[1] ?? '', dir), 'utf8'))
      .filter((css) => css.includes('@font-face'));
    expect(linked).toHaveLength(1);
    // Compared as booleans: a failed comparison would print 90 KB of fonts.
    expect(filled.textContent === linked[0]).toBe(true);
    expect(filled.textContent).toMatch(/url\(["']?data:font\/woff2/);
  });

  // The reveal order (`--step:N`) may stay: without it only the stagger is lost.
  it.each(NAMES)('%s: no shape is coloured by a style attribute', (name) => {
    const html = readFileSync(new URL(`${name}.html`, dir), 'utf8');
    for (const [svg] of html.matchAll(/<svg[\s>][\s\S]*?<\/svg>/g)) {
      const styles = [...svg.matchAll(/ style="([^"]*)"/g)].map((m) => m[1] ?? '');
      expect(styles.filter((s) => !/^--step:\d+$/.test(s))).toEqual([]);
    }
  });

  // Citations follow main: each one's anchor is the text of a line it cites.
  // `node apps/editor/shell/scripts/anchors.ts --fix` finds a moved one again.
  it("keeps every citation's anchor on its line", () => {
    const root = new URL('../../../../', import.meta.url);
    const readRepo = (p: string): string | undefined => {
      try {
        return readFileSync(new URL(p, root), 'utf8');
      } catch {
        return undefined;
      }
    };
    for (const name of NAMES) {
      const cites = citations(read(name));
      expect(cites.length, `${name} cites no code`).toBeGreaterThan(0);
      for (const c of cites)
        expect(problemOf(c, readRepo), `${name}: ${c.label ?? ''}`).toBe(undefined);
    }
  });

  for (const build of BUILDS) {
    it(`${build}: the threads, pools and workers drawn are the ones the shell starts`, () => {
      const d = read(build);
      const t = THREADS[build];
      expect(boxThreads(d)).toBe(threadsOf(build));
      expect(labels(d.boundaries).some((l) => l.startsWith('Bus worker'))).toBe(t.bus);
      sameMembers(named(d, 'Pool'), Object.values(t.pools));
      sameMembers(
        named(d, 'Own worker').map((n) => n.replace(/-n$/, '')),
        t.own,
      );
      sameMembers(named(d, 'Worker'), Object.values(t.workers));
      expect(isolates(d)).toBe(Object.keys(t.pools).length + t.own.length);
    });
  }

  it('start-up: the parts are spawned in the shell’s order, with their ids and mf: srcs', () => {
    const spawns = (read('start-up').messages ?? []).filter((m) => m.label?.startsWith('spawn('));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- manifestOf only stores the surface
    const surface = {} as Element;
    expect(spawns).toHaveLength(PARTS.length);
    PARTS.forEach((part, i) => {
      const m = manifestOf(part, surface);
      expect(spawns[i]?.label).toBe(`spawn({ id: '${m.id}', src: '${m.src}' })`);
      expect(spawns[i]?.note).toMatch(new RegExp(`^in pool ${String(m.pool)},`));
    });
  });
});
