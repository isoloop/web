// The engine with no kernel (decisions 8 and 68): the parse loop (drive.ts)
// around the default engine, for the two native builds. In the plain native
// build the page calls it on the main thread, and its output goes through
// the writer worker (decision 80); in the native + worker build it runs in a
// worker of the page's own (`serveEngine`), which has sync access handles,
// and talks to the page over `postMessage` (`editor-contracts/engine-port`).
import type { EngineCall, EngineEvent } from 'editor-contracts/engine-port';
import type { Engine } from '../contract/engine.ts';
import { driveEngine, type Driver, type DriverOptions } from './drive.ts';
import { createDefaultEngine } from './start.ts';
import { writerOutput, type WriterPort } from './writer.ts';

export interface DefaultDriverOptions extends Omit<DriverOptions, 'engine'> {
  /**
   * Starts the writer worker the engine writes its output through, for an
   * engine on the main thread (decision 80). It ends when the driver stops.
   * Default: none, so output goes to OPFS where this context can, and to
   * memory elsewhere.
   */
  writer?: () => WriterPort;
}

/**
 * The default engine, driven with no bus: the TypeScript engine, writing its
 * output where `options.writer` says. `stop` ends the writer worker too.
 */
export function driveDefaultEngine({ writer: start, ...options }: DefaultDriverOptions): Driver {
  const writer = start && writerOutput(start);
  const driver = driveEngine({
    ...options,
    engine: createDefaultEngine(writer && ((id) => writer.openOutput(id))),
  });
  return {
    get halted() {
      return driver.halted;
    },
    get at() {
      return driver.at;
    },
    open: (file, from) => driver.open(file, from),
    query: (plan, planId) => driver.query(plan, planId),
    page: (request) => driver.page(request),
    block: () => driver.block(),
    crash: () => driver.crash(),
    stop: () => driver.stop().finally(() => writer?.end()),
  };
}

/**
 * The worker's side of the native + worker build: runs the default engine
 * and answers the page's {@link EngineCall}s through `post`, one message per
 * slice's state, so the page gets errors, progress, stats and the
 * checkpoint together. Says it's up at once. `block` busy-loops the worker;
 * a crash is the page ending the worker, so there's no call for it.
 * @param post Sends an event to the page.
 * @returns Takes each call the page sends.
 */
export function serveEngine(
  post: (event: EngineEvent) => void,
  options: Pick<DriverOptions, 'readFile' | 'publishEveryMs'> & { engine?: Engine } = {},
): (call: EngineCall) => void {
  const { engine, ...rest } = options;
  const handlers: Pick<DriverOptions, 'onState' | 'onBlocked'> = {
    onState: (state) => post({ event: 'state', state }),
    onBlocked: (progress) => post({ event: 'blocked', progress }),
  };
  const driver = engine
    ? driveEngine({ ...rest, ...handlers, engine })
    : driveDefaultEngine({ ...rest, ...handlers });
  post({ event: 'started' });
  return (call) => {
    switch (call.call) {
      case 'open':
        driver.open(call.file, call.from);
        return;
      case 'query':
        driver.query(call.plan, call.planId);
        return;
      case 'page':
        void driver.page(call.ask).then((page) => post({ event: 'page', n: call.n, page }));
        return;
      case 'block':
        driver.block();
        return;
      default:
    }
  };
}
