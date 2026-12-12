// The writer worker (decision 80): the main-thread engine's output goes
// through it to OPFS, since only a worker has a sync access handle. Served
// from the shell's origin, as a worker script must be; its code is the engine
// remote's `serveWriter`, loaded from `./Engine` with Module Federation's
// runtime. Calls that come while it loads wait, and if it can't load, every
// call fails with why.
import { createInstance } from '@module-federation/runtime';
import { basesFrom, entriesOf } from './remotes.ts';

// The calls and answers are the engine's own (its `writer.ts`); the shell
// passes them through unread.
type Serve = (post: (answer: unknown) => void) => (call: unknown) => void;

const post = (answer: unknown): void => self.postMessage(answer);
const early: unknown[] = [];
let take: ((call: unknown) => void) | undefined;
self.addEventListener('message', (e: MessageEvent<unknown>) => {
  if (take) take(e.data);
  else early.push(e.data);
});

const { engine } = entriesOf(
  basesFrom({
    editor: import.meta.env.VITE_EDITOR_REMOTE,
    engine: import.meta.env.VITE_ENGINE_REMOTE,
  }),
);
const mf = createInstance({
  name: 'writer',
  remotes: [{ name: 'engine', entry: engine, type: 'module' }],
  // The entry as an ES module, as `@isoloop/federation`'s loader takes it in
  // an isolate: in a worker the runtime would otherwise read it as a Node.js
  // entry, through `eval`, which the CSP refuses.
  plugins: [
    {
      name: 'writer-esm-entry',
      loadEntry: ({ remoteInfo }) => import(/* @vite-ignore */ remoteInfo.entry),
    },
  ],
});
mf.loadRemote<{ serveWriter: Serve }>('engine/Engine').then(
  (mod) => {
    if (!mod) throw new Error('the engine remote gave nothing for ./Engine');
    take = mod.serveWriter(post);
    for (const call of early.splice(0)) take(call);
  },
  (e: unknown) => {
    console.error('The output writer could not load the engine remote:', e);
    post({
      failed: {
        name: 'Error',
        message: `the output writer could not load the engine remote: ${e instanceof Error ? e.message : String(e)}`,
        dom: false,
      },
    });
  },
);
