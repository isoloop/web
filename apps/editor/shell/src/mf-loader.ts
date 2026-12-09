// The `mf` scheme's loader entry (ADR 0027, decision 16): built as a worker
// module (`?isolate`), imported once by each worker that loads a remote, and
// giving it the shared Preact. Its messages go to the console as usual and to
// the page too, on a BroadcastChannel, so the status bar can count them and
// the smoke spec can assert there are none on every engine.
import { defineMfLoader } from '@isoloop/federation/loader';
import { MF_CHANNEL } from './mf-channel.ts';
import { PREACT_SHARED } from './preact.ts';

const channel = new BroadcastChannel(MF_CHANNEL);

export default defineMfLoader({
  shared: PREACT_SHARED,
  warn: (message) => {
    console.warn(message);
    channel.postMessage(message);
  },
});
