import { isoloop } from '@isoloop/vite';
import { ui } from 'ui/vite';
import { defineConfig } from 'vite';
import { browserCheck } from '../../../shared/browser-check.ts';
import { unindexed } from '../../../shared/search.ts';
import { editorCsp } from './csp.ts';
import { LOCAL_BASES, originsOf, PORTS } from './src/remotes.ts';

// The large-file editor's shell (M9, decision 6): React, built with Vite. It
// loads the editor and engine remotes, each on the main thread or as an
// isolate (decision 14), from their own origins, whose CSP entries come from
// the bases the build points at (src/remotes.ts).
const bases = {
  editor: process.env['VITE_EDITOR_REMOTE'] ?? LOCAL_BASES.editor,
  engine: process.env['VITE_ENGINE_REMOTE'] ?? LOCAL_BASES.engine,
};

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
  plugins: [
    browserCheck('isoloop'),
    isoloop({ csp: editorCsp(originsOf(bases)) }),
    ui({ meta: () => unindexed('Large-file editor') }),
  ],
  base: './',
  worker: { format: 'es' },
  build: { target: 'esnext' },
  server: { port: PORTS.shell, strictPort: true },
  preview: { port: PORTS.shell, strictPort: true },
});
