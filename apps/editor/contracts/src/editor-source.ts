// What the editor remote reads in the native builds, where there is no bus
// (decisions 8 and 68): the same values decision 10's topics carry, from a
// plain store the shell keeps. The editor's `./Editor` mounts on it with
// `mountNativeEditor`.
import type { LineError, PageReply, Progress, Stats } from './contracts.ts';
import type { EnginePlan, PageAsk } from './engine-port.ts';

/** A value that changes: its newest, and a way to hear when it does. */
export interface Watched<T> {
  get(): T | undefined;
  /** Calls `fn` after each change; returns the function that stops it. */
  subscribe(fn: () => void): () => void;
}

export interface EditorSource {
  /** The engine's newest progress, as on `parse.progress`. */
  progress: Watched<Progress>;
  /** The engine's newest stats, as on `parse.stats`. */
  stats: Watched<Stats>;
  /**
   * Calls `fn` with each error the store holds, then with each new one, as
   * `parse.errors` from `earliest` does; returns the function that stops it.
   */
  errors(fn: (error: LineError) => void): () => void;
  /** Asks the engine for a page. */
  page(ask: PageAsk): Promise<PageReply>;
  /** Sets the plan, with its fresh `planId`, as the query box publishes on `query`. */
  query(value: EnginePlan & { planId: string }): Promise<void>;
}
