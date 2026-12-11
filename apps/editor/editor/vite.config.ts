import { fileURLToPath } from 'node:url';
import { isoloop } from '@isoloop/vite';
import { federation } from '@module-federation/vite';
import { defineConfig } from 'vite';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

// The editor remote (M9, decision 6): Preact, built with Vite and Module
// Federation. `./Editor` renders on the main thread, `./Editor.isolate`
// through the Preact adapter in an isolate (decision 7). Preact is shared as
// a singleton, so the remote uses the shell's copy on the main thread and the
// loader entry's in a worker; all three are pinned to one exact version
// (the `preact` catalog), so no `mf:` message is printed (decisions 58, 60).
// Vite records each subpath at the package root's version (decision 59).
const SHARED = { singleton: true };

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  base: './',
  build: {
    target: 'esnext',
    outDir: 'dist',
    emptyOutDir: true,
    // Vite needs an entry of its own; the remote's real one is remoteEntry.js.
    rolldownOptions: { input: { entry: here('./src/remote/Editor.main.tsx') } },
  },
  plugins: [
    // A lazy `import()` that runs in an isolate loads without Vite's preload
    // helper, which needs the page's `document` (the Module Federation guide).
    isoloop(),
    federation({
      name: 'editor',
      filename: 'remoteEntry.js',
      exposes: {
        './Editor': './src/remote/Editor.main.tsx',
        './Editor.isolate': './src/remote/Editor.isolate.tsx',
      },
      shared: { preact: SHARED, 'preact/hooks': SHARED, 'preact/jsx-runtime': SHARED },
      dts: false,
    }),
  ],
});
