// The engine remote's one piece of code, run on the main thread by `./Engine`
// and in an isolate by `./Engine.isolate` (decision 7). For now (A1) it only
// says it's up, with an empty `parse.progress`; the TypeScript engine (A3)
// wires `file.opened`, `query`, `parse.*` and `results.page` to the
// `Engine` contract here.
import type { EditorBus } from 'editor-contracts/bus';
import { parseProgress } from 'editor-contracts';

/**
 * Starts the engine on a bus.
 * @param bus The shell's kernel on the main thread, or `ctx.bus` in an isolate.
 * @returns Stops it.
 */
export function startEngine(bus: EditorBus): () => void {
  // Keyless: the topic keeps its last record only.
  void bus.publish(parseProgress, { bytes: 0, lines: 0, ms: 0, reparsedBytes: 0 });
  return () => {};
}
