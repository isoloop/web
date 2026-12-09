import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import { defineConfig } from '@rsbuild/core';

// The engine remote (M9, decision 6): plain TypeScript, built with Rsbuild and
// Module Federation, with an ES module entry, since a `var` entry fails in a
// worker (the first spike; ADR 0027 point 7). `./Engine` runs on the main
// thread, `./Engine.isolate` as a headless isolate. It shares nothing: it
// imports no UI framework, and `@isoloop/runtime` is bundled, as every
// isolate's is.
export default defineConfig({
  // Rsbuild needs an entry of its own; the remote's real one is remoteEntry.js.
  source: { entry: { index: './src/remote/Engine.ts' } },
  output: {
    target: 'web',
    module: true,
    distPath: { root: 'dist' },
    cleanDistPath: true,
    // Chunks load from wherever remoteEntry.js was loaded from.
    assetPrefix: 'auto',
  },
  tools: { htmlPlugin: false },
  plugins: [
    pluginModuleFederation({
      name: 'engine',
      filename: 'remoteEntry.js',
      library: { type: 'module' },
      exposes: {
        './Engine': './src/remote/Engine.ts',
        './Engine.isolate': './src/remote/Engine.isolate.ts',
      },
      dts: false,
    }),
  ],
});
