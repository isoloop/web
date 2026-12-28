// The editor's side of the block control (decisions 12 and 95), the same in
// its isolate and on the main thread.
import { BLOCK_MS, busy, partBlock } from 'editor-contracts';
import type { EditorBus } from 'editor-contracts/bus';

/**
 * Keeps the editor's thread busy for `BLOCK_MS` on each `part.block` naming
 * the editor. From `latest`, so a restarted editor never blocks on a record
 * from before.
 * @returns The function that stops it.
 */
export function blockOnRequest(bus: Pick<EditorBus, 'subscribe'>): () => void {
  return bus.subscribe(
    partBlock,
    (record) => {
      if (record.value.part === 'editor') busy(BLOCK_MS);
    },
    { from: 'latest' },
  );
}
