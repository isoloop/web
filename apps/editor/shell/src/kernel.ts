// The shell's kernel: the bus with the editor's topics, and the `mf` source
// scheme, so an isolate's `src` can be `mf:<remote>/<expose>` (decision 16).
import { mfSource } from '@isoloop/federation';
import { createKernel, type Kernel } from '@isoloop/host';
import workers from 'virtual:isoloop/workers';
import list from './contracts.ts';
import contractsUrl from './contracts.ts?isolate';
import type { LoaderData } from './mf-channel.ts';
import mfLoader from './mf-loader.ts?isolate';
import { PAGE_ID } from './page-id.ts';
import type { RemoteName } from './remotes.ts';

export function createEditorKernel(entries: Readonly<Record<RemoteName, string>>): Kernel {
  const mf = mfSource({
    loader: mfLoader,
    remotes: { editor: { entry: entries.editor }, engine: { entry: entries.engine } },
  });
  // The page's id goes to the loader with each load, around the scheme's own data.
  const data: LoaderData = { page: PAGE_ID, mf: mf.data };
  return createKernel({
    contracts: { url: contractsUrl, list },
    workers,
    sources: { mf: { ...mf, data } },
  });
}
