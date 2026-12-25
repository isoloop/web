import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDiagramFiles,
  decodeDataUrl,
  editorDiagrams,
  extractDataUrls,
  inlineLeftovers,
  patchViewerScript,
  DIAGRAM_CSP,
  DIAGRAM_ORDER,
  readDiagrams,
  viewBoxRatio,
  rewritePage,
  stylesToClasses,
} from './diagrams.ts';

describe('stylesToClasses', () => {
  it('turns style attributes into shared classes, merging an existing class', () => {
    const html =
      '<g class="node" style="--step:3"><rect style="fill: var(--arrow-emphasis)"/></g><g style="--step:3"></g>';
    const { html: out, rules } = stylesToClasses(html);
    expect(out).not.toContain('style=');
    const [step, fill] = [...rules.keys()];
    expect(out).toContain(`<g class="node ${step}">`);
    expect(out).toContain(`<rect class="${fill}"/>`);
    expect(out.match(new RegExp(step ?? 'x', 'g'))).toHaveLength(2);
    // Custom properties keep normal priority; other declarations outrank the viewer's rules.
    expect(rules.get(step ?? '')).toBe(`.${step} { --step:3; }`);
    expect(rules.get(fill ?? '')).toBe(`.${fill} { fill: var(--arrow-emphasis) !important; }`);
  });

  it('leaves script blocks alone, and attribute values holding >', () => {
    const html =
      '<script type="application/json">{"a":"<b style=\\"x\\">"}</script><p title="a > b" style="color: red">t</p>';
    const { html: out } = stylesToClasses(html);
    expect(out).toContain('{"a":"<b style=\\"x\\">"}');
    expect(out).toMatch(/<p class="dg-s-[0-9a-f]+" title="a > b">t<\/p>/);
  });
});

describe('inlineLeftovers', () => {
  it('allows JSON data blocks and external scripts', () => {
    expect(
      inlineLeftovers('<script type="application/json">{}</script><script src="./v.js"></script>'),
    ).toEqual([]);
  });

  it('finds what the policy would block', () => {
    const found = inlineLeftovers(
      '<script>alert(1)</script><style>p{}</style><p style="x" onclick="y"><img src="data:image/png;base64,AA">',
    );
    expect(found.join(' | ')).toMatch(
      /inline <script>.*<style> block.*style attribute.*event handler.*data: URL/,
    );
  });
});

describe('rewritePage', () => {
  it('puts the policy, the theme script and the CSS first in <head>', () => {
    const out = rewritePage(
      '<html><head><title>t</title></head><body style="--step:1"></body></html>',
      new Map(),
      {
        csp: "default-src 'self'",
        themeSrc: '/assets/ui-theme-1.js',
        inlineCss: './dg-inline-1.css',
      },
    );
    expect(out).toMatch(
      /^<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'"><script src="\/assets\/ui-theme-1.js" data-archify><\/script><link rel="stylesheet" href=".\/dg-inline-1.css"><meta name="robots" content="noindex, indexifembedded"><title>/,
    );
  });

  it('replaces the page’s own robots tag, and leaves one in a data block', () => {
    const data = '<script type="application/json">{"a":"<meta name=robots>"}</script>';
    const out = rewritePage(
      `<html><head><title>t</title><meta name="robots" content="noindex"></head><body>${data}</body></html>`,
      new Map(),
      { csp: "default-src 'self'", themeSrc: '/t.js', inlineCss: './c.css' },
    );
    expect(out.replace(data, '').match(/<meta name="robots"[^>]*>/g)).toEqual([
      '<meta name="robots" content="noindex, indexifembedded">',
    ]);
    expect(out).toContain(data);
  });

  it('fails on anything inline it can not rewrite', () => {
    expect(() =>
      rewritePage('<html><head></head><body><style>p{}</style></body></html>', new Map(), {
        csp: 'x',
        themeSrc: '/t.js',
        inlineCss: './c.css',
      }),
    ).toThrow(/<style> block/);
  });
});

describe('extractDataUrls', () => {
  it('moves data: URLs into files, whichever quotes they use', () => {
    const svg = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
    const css = `a{background:url("${svg}")} @font-face{src:url(data:font/woff2;base64,d09GMg==)}`;
    const { css: out, files } = extractDataUrls(css);
    expect(out).not.toContain('data:');
    expect(
      files.map((f) => f.fileName.split('.').pop() ?? '').toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(['svg', 'woff2']);
    expect(out).toMatch(/url\("\.\/dg-[0-9a-f]+\.svg"\)/);
  });

  it('decodes base64 and percent-encoded payloads', () => {
    expect(new TextDecoder().decode(decodeDataUrl('data:image/svg+xml,%3Csvg%2F%3E').bytes)).toBe(
      '<svg/>',
    );
    expect([...decodeDataUrl('data:font/woff2;base64,AAE=').bytes]).toEqual([0, 1]);
  });

  it('refuses a type it has no file extension for', () => {
    expect(() => extractDataUrls('a{b:url(data:application/x-foo,zz)}')).toThrow(/no file type/);
  });
});

describe('patchViewerScript', () => {
  const viewer = [
    'function f(rules) {',
    "  var style = document.createElement('style');",
    "  style.setAttribute('data-ambient-flow-keyframes', 'true');",
    "  style.textContent = rules.join('\\n');",
    '  document.head.appendChild(style);',
    '}',
  ].join('\n');

  it('swaps the created <style> element for a constructable stylesheet', () => {
    const out = patchViewerScript(viewer);
    expect(out).not.toContain("createElement('style')");
    expect(out).toContain('new CSSStyleSheet()');
    expect(out).toContain('document.adoptedStyleSheets');
  });

  it('leaves a script without one alone', () => {
    expect(patchViewerScript('var a = 1;')).toBe('var a = 1;');
  });

  it('fails on a <style> element it does not recognise', () => {
    expect(() =>
      patchViewerScript("var s = document.createElement('style'); s.textContent = x;"),
    ).toThrow(/patchViewerScript/);
  });
});

describe('readDiagrams', () => {
  it('takes each title from the JSON’s meta, falling back to the name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'diagrams-'));
    for (const name of DIAGRAM_ORDER) {
      const json = name === 'placement' ? {} : { meta: { title: `Title of ${name}` } };
      writeFileSync(join(dir, `${name}.json`), JSON.stringify(json));
    }
    const out = readDiagrams(dir);
    expect(out[0]).toEqual({ name: 'runtime-topology', title: 'Title of runtime-topology' });
    expect(out.find((d) => d.name === 'placement')?.title).toBe('placement');
  });
});

describe('viewBoxRatio', () => {
  it('reads the drawing’s viewBox, not an icon’s before it', () => {
    const html =
      '<svg viewBox="0 0 16 16"></svg><div class="diagram-container" id="d"><svg class="x" viewBox="0 0 1422 846"></svg></div>';
    expect(viewBoxRatio(html)).toBeCloseTo(1422 / 846);
    expect(viewBoxRatio('<div class="diagram-container"><svg></svg></div>')).toBeUndefined();
    expect(viewBoxRatio('<svg viewBox="0 0 2 1"></svg>')).toBeUndefined();
  });
});

describe('the editor’s diagrams', () => {
  const dir = fileURLToPath(new URL('../../editor/architecture', import.meta.url));
  const opts = { csp: DIAGRAM_CSP, themeSrc: '/assets/ui-theme-1.js' };
  const build = (from: string): Map<string, string> =>
    new Map(
      buildDiagramFiles(editorDiagrams(from), opts).map((f) => [
        f.fileName,
        typeof f.source === 'string' ? f.source : '',
      ]),
    );
  const PAGES = ['isoloop', 'native', 'native-workers', 'start-up'];

  it('come out as four pages under /examples/editor/architecture/, with the files they load', () => {
    const files = build(dir);
    const at = 'examples/editor/architecture/';
    expect([...files.keys()].filter((f) => f.endsWith('.html')).toSorted()).toEqual(
      PAGES.map((name) => `${at}${name}.html`).toSorted(),
    );
    for (const [name, source] of files) {
      expect(name.startsWith(at), name).toBe(true);
      const loads = name.endsWith('.css')
        ? source.matchAll(/url\("\.\/([^"]+)"\)/g)
        : name.endsWith('.html')
          ? source.matchAll(/<(?:script|link)\b[^>]*\s(?:src|href)="\.\/([^"]+)"/g)
          : [];
      for (const [, file] of loads)
        expect(files.has(`${at}${file}`), `${name}: ${file}`).toBe(true);
    }
  });

  it('carry the policy first in <head>, one robots tag, and nothing inline', () => {
    const files = build(dir);
    for (const name of PAGES) {
      const html = files.get(`examples/editor/architecture/${name}.html`) ?? '';
      expect(html, name).toMatch(
        /<head>\s*<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' blob:">/,
      );
      expect(html.match(/<meta\b[^>]*\bname="robots"[^>]*>/g), name).toEqual([
        '<meta name="robots" content="noindex, indexifembedded">',
      ]);
      expect(inlineLeftovers(html), name).toEqual([]);
      expect(html, name).toContain('<script type="text/plain" id="archify-fonts"></script>');
    }
  });

  // The viewer's Export takes the fonts from this script, so its data: URLs stay.
  it('keep the fonts as text in the script that fills the fonts block', () => {
    const files = build(dir);
    for (const name of PAGES) {
      const at = 'examples/editor/architecture/';
      const html = files.get(`${at}${name}.html`) ?? '';
      const script = /<script src="\.\/(viewer-[^"]+\.js)" defer>/.exec(html)?.[1] ?? '';
      expect(files.get(at + script)?.includes('url(data:font/woff2;base64,'), name).toBe(true);
    }
  });

  it('fail the build when a page brings something inline', () => {
    const copy = mkdtempSync(join(tmpdir(), 'editor-diagrams-'));
    cpSync(dir, copy, { recursive: true });
    const page = join(copy, 'native.html');
    const html = readFileSync(page, 'utf8');
    for (const [inline, error] of [
      ['<style>p{}</style>', /<style> block/],
      ['<script>alert(1)</script>', /inline <script>/],
      ['<p onclick="x()"></p>', /event handler/],
    ] as const) {
      writeFileSync(page, html.replace('</body>', `${inline}</body>`));
      expect(() => build(copy), inline).toThrow(error);
    }
  });
});
