// The writer worker's start (decision 80): it takes the calls the engine
// sends, holding those that come while the engine remote loads, and hands
// them to the remote's `serveWriter`. The shell reads none of them. If the
// remote doesn't load, or has no `serveWriter`, it sends `{ failed }`, the one
// message it builds itself, so every call the engine made fails with why and
// the parse stops with `failed`.

/**
 * Starts serving the engine's calls once `load` gives the engine remote's
 * `./Engine`.
 * @param load Loads `./Engine`.
 * @param post Sends a message to the engine.
 * @returns Takes each call the engine sends.
 */
export function bootWriter(
  load: () => Promise<unknown>,
  post: (message: unknown) => void,
): (call: unknown) => void {
  const early: unknown[] = [];
  let take: ((call: unknown) => void) | undefined;
  let failed = false;
  /** The remote's `serveWriter(post)`, started: the way it takes calls. */
  const serve = (mod: unknown): ((call: unknown) => void) => {
    const fn: unknown =
      typeof mod === 'object' && mod !== null ? Reflect.get(mod, 'serveWriter') : undefined;
    if (typeof fn !== 'function')
      throw new Error('the engine remote has no serveWriter on ./Engine');
    const takes: unknown = Reflect.apply(fn, undefined, [post]);
    if (typeof takes !== 'function')
      throw new Error("the engine remote's serveWriter gave no handler");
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
      console.error('The output writer could not load the engine remote:', e);
      post({
        failed: {
          name: 'Error',
          message: `the output writer could not load the engine remote: ${e instanceof Error ? e.message : String(e)}`,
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
