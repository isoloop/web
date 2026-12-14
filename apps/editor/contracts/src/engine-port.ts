// The engine in a worker of the page's own, with no kernel (decision 8's
// native + worker build, decision 68): the calls the page posts to it and
// what it posts back. The worker runs the engine remote's parse loop
// (`serveEngine` on `./Engine`), which sends what the Isoloop build's engine
// publishes on `parse.*`, stamped by the same code (decisions 85, 86, 88, 89
// and 91), and the page talks to it with `engineClient`. The shell's worker
// file passes the messages on and reads none; the one it builds itself is
// `{ failed }`, when the engine remote doesn't load in it.
//
// No Isoloop code: the types come from the topics, the values from nowhere.
import type { OutputOf } from '@isoloop/bus';
import type { z } from 'zod';
import type {
  LineError,
  PageReply,
  parseCheckpoint,
  plan,
  Progress,
  resultsPage,
  Stats,
} from './contracts.ts';

/** A file to parse, as `file.opened` carries it: its handle, or its path in OPFS. */
export type EngineFile = { id: string; name: string; size: number } & (
  | { file: Blob }
  | { path: string }
);

/** Where a parse got to, as `parse.checkpoint` carries it. */
export type EngineCheckpoint = OutputOf<typeof parseCheckpoint>;

/** A plan, as `query` carries it without its id. */
export type EnginePlan = z.output<typeof plan>;

/** A page asked for, as `results.page` asks. */
export type PageAsk = OutputOf<typeof resultsPage>;

/**
 * A call the page posts; `page` calls are numbered so their answers find
 * them. `block` keeps the worker busy for `BLOCK_MS` (decisions 12 and 68).
 */
export type EngineCall =
  | { call: 'open'; file: EngineFile; from?: EngineCheckpoint }
  | { call: 'query'; plan: EnginePlan; planId: string }
  | { call: 'page'; n: number; ask: PageAsk }
  | { call: 'block' };

/** What the parse loop sends after a slice, all in one message. */
export interface EngineState {
  /** The slice's errors among the file's first 100, each with the file's id. */
  errors: LineError[];
  progress: Progress;
  stats: Stats;
  checkpoint: EngineCheckpoint;
  done: boolean;
}

/** An error as it crosses from the worker: a `DOMException` keeps its name. */
export type SentFailure = { name: string; message: string; dom: boolean };

/** What the worker posts. */
export type EngineEvent =
  /** The engine is up and takes calls, before any file. */
  | { event: 'started' }
  | { event: 'state'; state: EngineState }
  /** The parse stopped: the progress it had, with `blocked` (decision 78). */
  | { event: 'blocked'; progress: Progress }
  | { event: 'page'; n: number; page: PageReply }
  /** The engine remote didn't load in the worker: every call fails. */
  | { failed: SentFailure };

/** The worker as the page sees it: a `Worker`, or a test's fake. */
export interface EnginePort {
  postMessage(call: EngineCall): void;
  addEventListener(type: 'message', fn: (e: { data: EngineEvent }) => void): void;
  addEventListener(type: 'error', fn: (e: { message?: string }) => void): void;
  terminate(): void;
}

/** What the page hears from the engine. */
export interface EngineListener {
  /** The engine is up: the Isoloop build's start record on `parse.progress`. */
  started(): void;
  state(state: EngineState): void;
  blocked(progress: Progress): void;
  /** The worker failed, or the engine remote didn't load in it. */
  failed(message: string): void;
}

export interface EngineClient {
  open(file: EngineFile, from?: EngineCheckpoint): void;
  query(plan: EnginePlan, planId: string): void;
  /** Rejects once the worker has failed. */
  page(ask: PageAsk): Promise<PageReply>;
  /** Keeps the worker busy for `BLOCK_MS`. */
  block(): void;
  /** Ends the worker; pages waiting for an answer reject. */
  terminate(): void;
}

/**
 * The page's side of the engine's worker.
 * @param port The worker.
 * @param listener Hears what the engine sends.
 */
export function engineClient(port: EnginePort, listener: EngineListener): EngineClient {
  let next = 0;
  let failure: Error | undefined;
  const waiting = new Map<number, { resolve(page: PageReply): void; reject(e: Error): void }>();

  /** Every call fails from now on; the listener hears why, unless the page ended the worker. */
  const fail = (message: string, tell = true): void => {
    if (failure) return;
    failure = new Error(message);
    for (const w of waiting.values()) w.reject(failure);
    waiting.clear();
    if (tell) listener.failed(message);
  };

  port.addEventListener('message', ({ data }) => {
    if ('failed' in data) {
      fail(data.failed.message);
      return;
    }
    switch (data.event) {
      case 'started':
        listener.started();
        return;
      case 'state':
        listener.state(data.state);
        return;
      case 'blocked':
        listener.blocked(data.progress);
        return;
      case 'page': {
        const w = waiting.get(data.n);
        waiting.delete(data.n);
        w?.resolve(data.page);
        return;
      }
      default:
    }
  });
  port.addEventListener('error', (e) => {
    fail(e.message ? `its worker failed: ${e.message}` : 'its worker failed');
  });

  const send = (call: EngineCall): void => {
    if (!failure) port.postMessage(call);
  };

  return {
    open: (file, from) => send(from ? { call: 'open', file, from } : { call: 'open', file }),
    query: (p, planId) => send({ call: 'query', plan: p, planId }),
    block: () => send({ call: 'block' }),
    page(ask) {
      if (failure) return Promise.reject(failure);
      next += 1;
      const n = next;
      const answer = new Promise<PageReply>((resolve, reject) => {
        waiting.set(n, { resolve, reject });
      });
      port.postMessage({ call: 'page', n, ask });
      return answer;
    },
    terminate() {
      port.terminate();
      fail('the engine’s worker has ended', false);
    },
  };
}
