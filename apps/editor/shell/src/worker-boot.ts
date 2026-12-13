// The start of the shell's two workers that run the engine remote's code: the
// writer worker (decision 80) and, in the native + worker build, the
// engine's own worker (decision 8). Each takes the calls the page sends,
// holding those that come while the engine remote loads, and hands them to
// the remote's `serveWriter` or `serveEngine`. The shell reads none of them.
// If the remote doesn't load, or lacks that function, it sends `{ failed }`,
// the one message it builds itself, so every call the page made fails with
// why: the parse stops with `failed`, or the engine shows it didn't start.

/** Which of the engine remote's functions a worker serves, and what the worker is called in messages. */
type Served = { serve: 'serveWriter' | 'serveEngine'; what: string };

const WRITER: Served = { serve: 'serveWriter', what: 'the output writer' };
const ENGINE: Served = { serve: 'serveEngine', what: 'the engine’s worker' };

/**
 * Starts serving the writer's calls once `load` gives the engine remote's
 * `./Engine`.
 * @param load Loads `./Engine`.
 * @param post Sends a message to the page.
 * @returns Takes each call the page sends.
 */
export const bootWriter = (
  load: () => Promise<unknown>,
  post: (message: unknown) => void,
): ((call: unknown) => void) => boot(WRITER, load, post);

/** As {@link bootWriter}, for the engine's own worker in the native + worker build. */
export const bootEngine = (
  load: () => Promise<unknown>,
  post: (message: unknown) => void,
): ((call: unknown) => void) => boot(ENGINE, load, post);

function boot(
  { serve: name, what }: Served,
  load: () => Promise<unknown>,
  post: (message: unknown) => void,
): (call: unknown) => void {
  const early: unknown[] = [];
  let take: ((call: unknown) => void) | undefined;
  let failed = false;
  /** The remote's `serveWriter(post)` or `serveEngine(post)`, started: the way it takes calls. */
  const serve = (mod: unknown): ((call: unknown) => void) => {
    const fn: unknown =
      typeof mod === 'object' && mod !== null ? Reflect.get(mod, name) : undefined;
    if (typeof fn !== 'function') throw new Error(`the engine remote has no ${name} on ./Engine`);
    const takes: unknown = Reflect.apply(fn, undefined, [post]);
    if (typeof takes !== 'function') throw new Error(`the engine remote's ${name} gave no handler`);
    return (call) => {
      Reflect.apply(takes, undefined, [call]);
    };
  };
  load()
    .then((mod) => {
      take = serve(mod);
      for (const call of early.splice(0)) take(call);
    })
    .catch((e: unknown) => {
      failed = true;
      console.error(`${name}: ${what} could not load the engine remote:`, e);
      post({
        failed: {
          name: 'Error',
          message: `${what} could not load the engine remote: ${e instanceof Error ? e.message : String(e)}`,
          dom: false,
        },
      });
    });
  return (call) => {
    if (take) take(call);
    // After `{ failed }` the engine fails its calls itself, and sends no more.
    else if (!failed) early.push(call);
  };
}
