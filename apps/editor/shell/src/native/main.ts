// The plain native build's entry (decision 8): every remote on the main
// thread through Module Federation's runtime, with no kernel. The engine's
// output goes through the writer worker (decision 80), since the main thread
// has no sync access handle.
import '../../../../../shared/guard.ts';
import '../page.css';
import { mainThreadRemotes } from '../main-thread.ts';
import { entriesFromEnv } from '../remotes.ts';
import { startWriter } from '../writer.ts';
import { mainThreadEngine, type DriveDefaultEngine } from './engine.ts';
import { startNative } from './page.tsx';
import '../../../../../shared/booted.ts';

const remotes = mainThreadRemotes(entriesFromEnv());
const mainThread = async () => remotes;

await startNative({
  build: 'native',
  mainThread,
  engine: (store) =>
    mainThreadEngine(
      () => remotes.load<{ driveDefaultEngine?: DriveDefaultEngine }>('engine', 'Engine'),
      startWriter,
      store,
    ),
});
