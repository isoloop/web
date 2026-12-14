// `./Engine.isolate`: the same engine as a headless isolate, loaded by the
// shell's kernel with `src: 'mf:engine/Engine.isolate'` (decisions 7 and 16).
// `ctx.bus` answers `results.page` through `fromIsolateBus` (decision 71).
import { defineIsolate } from '@isoloop/runtime';
import { fromIsolateBus } from 'editor-contracts/bus';
import { startEngine } from './start.ts';

export default defineIsolate({
  start(ctx) {
    const shutdown = new AbortController();
    const engine = startEngine(fromIsolateBus(ctx.bus, shutdown.signal));
    ctx.onShutdown(() => {
      shutdown.abort();
      engine.stop();
    });
  },
});
