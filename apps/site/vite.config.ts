import { fileURLToPath } from 'node:url';
import { isPreview } from 'ui/preview';
import { ui } from 'ui/vite';
import { defineConfig } from 'vite';
import { loadAlternatives } from './build/alternatives.ts';
import { loadBenchmarks } from './build/benchmarks.ts';
import { loadChangelog } from './build/changelog.ts';
import { editorDiagrams, libraryDiagrams, readDiagrams } from './build/diagrams.ts';
import { loadExamples } from './build/examples.ts';
import { loadFeatures } from './build/features.ts';
import { buildLlms } from './build/docs/llms.ts';
import { searchIndex } from './build/docs/search.ts';
import { docsPage } from './src/copy.ts';
import { docsNav, loadDocs } from './build/docs/pages.ts';
import {
  ensureLibrary,
  apiDir,
  guidesDir,
  libraryReader,
  libraryVersion,
  readPin,
} from './build/library.ts';
import { loadSamples } from './build/samples.ts';
import { docInputs, site } from './build/plugin.ts';
import { rules } from './build/rules.ts';
import { PAGES } from './src/pages/index.ts';

// isoloop.dev's own pages (ADR 0002, as amended): the landing page, the
// features, how it works, the examples hub, the editor's diagrams, the benchmarks, the changelog, the docs pages and the 404. Each index.html is a one-line stub that the `site`
// plugin renders from a Preact page; `ui` adds the header, footer, tokens and
// theme script (ADR 0003). The dashboards and basic are built on their own and
// put next to this build by scripts/assemble-site.sh.
const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const siteDir = here('.');
const diagramsDir = ensureLibrary(siteDir);
const library = libraryReader(siteDir);
// The docs pages, from the guides at the pin (build/docs/pages.ts).
const pin = readPin(siteDir);
const kind = (path: string): 'file' | 'dir' | undefined =>
  library.has(path) ? (library.list(path).some((f) => f !== path) ? 'dir' : 'file') : undefined;
const docs = loadDocs({
  manifest: here('content/docs.json'),
  guidesDir: guidesDir(siteDir),
  apiDir: apiDir(siteDir),
  pin,
  kind,
});
const nav = docsNav(here('content/docs.json'), docs);
// The same pages for agents: llms.txt, llms-full.txt, a .md copy each (build/docs/llms.ts).
const llms = [
  ...buildLlms({ docs, guidesDir: guidesDir(siteDir), apiDir: apiDir(siteDir), pin, kind }),
  // The docs' search index (build/docs/search.ts), served and emitted as the llms files are.
  {
    fileName: 'docs/search.json',
    source: JSON.stringify(
      searchIndex(docs, [
        {
          t: docsPage.heading,
          h: '',
          u: '/docs/',
          s: docsPage.heading,
          x: [docsPage.lede, ...Object.values(docsPage.agents)].join(' '),
        },
      ]),
    ),
  },
];

export default defineConfig({
  plugins: [
    site({
      pages: PAGES,
      pagesModule: '/src/pages/index.ts',
      diagrams: [libraryDiagrams(diagramsDir), editorDiagrams(here('../editor/architecture'))],
      docs,
      llms,
      data: {
        examples: loadExamples(here('../..')),
        features: loadFeatures(here('content/features'), library, here('../..')),
        alternatives: loadAlternatives(here('content/alternatives.json')),
        diagrams: readDiagrams(diagramsDir),
        pin: readPin(siteDir),
        changelog: loadChangelog(library, readPin(siteDir)),
        samples: loadSamples(here('../samples/src')),
        docs,
        docsNav: nav,
        libraryVersion: libraryVersion(library),
        benchmarks: loadBenchmarks(here('content/benchmarks.json'), here('../..')),
      },
    }),
    // The rules board at /rules/, from the registry at the pin (build/rules.ts).
    rules(siteDir),
    ui({
      header: { version: { label: libraryVersion(library), href: '/changelog/' } },
      footer: true,
      // On next.isoloop.dev, the banner names the preview from the docs pin (ADR 0007).
      ...(isPreview() ? { preview: { version: libraryVersion(library) } } : {}),
    }),
  ],
  base: '/',
  build: {
    // No data: URLs: every asset is a same-origin file (ADR 0002, decision 8).
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: {
        home: here('index.html'),
        features: here('features/index.html'),
        'how-it-works': here('how-it-works/index.html'),
        examples: here('examples/index.html'),
        'editor-architecture': here('examples/editor/architecture/index.html'),
        benchmarks: here('benchmarks/index.html'),
        changelog: here('changelog/index.html'),
        docs: here('docs/index.html'),
        'not-found': here('404.html'),
        ...docInputs(siteDir.replace(/\/$/, ''), docs),
      },
    },
  },
});
