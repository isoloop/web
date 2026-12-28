// The `mf` scheme's loader entry (ADR 0027, decision 16): built as a worker
// module (`?isolate`), imported once by each worker that loads a remote, and
// giving it the shared Preact. Its messages go to the console as usual and to
// the page too, on the page's own BroadcastChannel, so the status bar can count
// them and the specs can check them on every engine.
import { defineMfLoader, type MfLoader } from '@isoloop/federation/loader';
import { mfChannel, type LoaderData } from './mf-channel.ts';
import { PREACT_SHARED } from './preact.ts';

/** Opened on the first load, which brings the page's id; a worker has one page. */
let channel: BroadcastChannel | undefined;

const loader = defineMfLoader({
  shared: PREACT_SHARED,
  warn: (message) => {
    console.warn(message);
    channel?.postMessage(message);
  },
});

const isLoaderData = (v: unknown): v is LoaderData =>
  typeof v === 'object' && v !== null && 'mf' in v && 'page' in v && typeof v.page === 'string';

const pageLoader: MfLoader = {
  load(rest, data) {
    // src/kernel.ts sends the page's id around the scheme's data, in the same build.
    // Without one the messages go to the console only, and the loader checks the data itself.
    if (!isLoaderData(data)) return loader.load(rest, data);
    channel ??= new BroadcastChannel(mfChannel(data.page));
    return loader.load(rest, data.mf);
  },
};

export default pageLoader;
