// The native builds' store (decisions 8 and 68): with no bus, the page keeps
// what decision 10's topics carry in the Isoloop build, as the engine sends
// it: the newest progress and stats, the errors (the last 1,000, as
// `parse.errors` keeps), and the newest checkpoint. The editor and the status
// bar read it; nothing is watched or retained past the page.
import type { LineError, Progress, Stats } from 'editor-contracts';
import type { EditorSource, Watched } from 'editor-contracts/editor-source';
import type { EngineCheckpoint, EngineListener, EngineState } from 'editor-contracts/engine-port';
import { lastNamed } from '../engine-down.ts';

/** The errors kept, as `parse.errors` keeps them. */
export const ERRORS_KEPT = 1_000;

/** The engine is up, before any file: the Isoloop engine's start record on `parse.progress`. */
export const STARTED: Progress = {
  bytes: 0,
  lines: 0,
  outputBytes: 0,
  outputLines: 0,
  ms: 0,
  reparsedBytes: 0,
};

/** A value that changes, with its listeners. */
export function watched<T>(): Watched<T> & { set(value: T): void } {
  let value: T | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      for (const fn of listeners) fn();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export interface ParseStore extends EngineListener {
  progress: Watched<Progress>;
  stats: Watched<Stats>;
  errors: EditorSource['errors'];
  /** The newest checkpoint the engine sent. A restart takes the one the native + worker engine keeps (src/native/engine.ts). */
  checkpoint(): EngineCheckpoint | undefined;
}

/**
 * The store, fed by the engine as an {@link EngineListener}. An engine that
 * failed is down for good and sends nothing more, so the store says so itself,
 * on the last progress that named a file (isoloop/web#526), or on the last one
 * when none did (isoloop/web#546).
 * @param onFailed Hears why the engine failed.
 */
export function createParseStore(onFailed: (message: string) => void): ParseStore {
  const progress = watched<Progress>();
  const stats = watched<Stats>();
  const errors: LineError[] = [];
  const errorListeners = new Set<(error: LineError) => void>();
  let checkpoint: EngineCheckpoint | undefined;
  const named = lastNamed();
  return {
    progress,
    stats,
    errors(fn) {
      for (const error of errors) fn(error);
      errorListeners.add(fn);
      return () => errorListeners.delete(fn);
    },
    checkpoint: () => checkpoint,
    started() {
      named.heard(STARTED);
      progress.set(STARTED);
    },
    state(state: EngineState) {
      for (const error of state.errors) {
        errors.push(error);
        for (const fn of errorListeners) fn(error);
      }
      errors.splice(0, Math.max(0, errors.length - ERRORS_KEPT));
      checkpoint = state.checkpoint;
      stats.set(state.stats);
      named.heard(state.progress);
      progress.set(state.progress);
    },
    blocked(next) {
      named.heard(next);
      progress.set(next);
    },
    failed(message) {
      const down = named.down();
      if (down) progress.set(down);
      onFailed(message);
    },
  };
}
