// `./Engine.isolate`: the same engine as a headless isolate, loaded by the
// shell's kernel with `src: 'mf:engine/Engine.isolate'` (decisions 7 and 16).
import { defineIsolate } from '@isoloop/runtime';
import { startEngine } from './start.ts';

export default defineIsolate({
  start(ctx) {
    ctx.onShutdown(startEngine(ctx.bus));
  },
});
