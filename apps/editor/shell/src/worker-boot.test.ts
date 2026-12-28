import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootWriter } from './worker-boot.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A promise and the way to resolve it. */
function deferred() {
  let resolve: ((value: unknown) => void) | undefined;
  const promise = new Promise<unknown>((r) => {
    resolve = r;
  });
  return { promise, resolve: (value: unknown) => resolve?.(value) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the writer worker’s start', () => {
  it('hands the calls that came while the remote loaded, then the rest, to serveWriter', async () => {
    const taken: unknown[] = [];
    const loading = deferred();
    const post = vi.fn();
    const take = bootWriter(() => loading.promise, post);
    take({ n: 1 });
    loading.resolve({
      serveWriter: (answer: (a: unknown) => void) => {
        answer('hello');
        return (call: unknown) => taken.push(call);
      },
    });
    await settle();
    take({ n: 2 });
    expect(taken).toEqual([{ n: 1 }, { n: 2 }]);
    expect(post).toHaveBeenCalledExactlyOnceWith('hello');
  });

  it.each([
    [
      'a remote with no serveWriter',
      () => Promise.resolve({ startEngine: () => {} }),
      'no serveWriter',
    ],
    ['a remote that gives nothing', () => Promise.resolve(null), 'no serveWriter'],
    ['a remote that does not load', () => Promise.reject(new Error('unreachable')), 'unreachable'],
  ])('sends { failed } for %s, so the engine’s calls fail', async (_what, load, why) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const post = vi.fn();
    const take = bootWriter(load, post);
    take({ n: 1 });
    await settle();
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]?.[0]).toMatchObject({ failed: { name: 'Error', dom: false } });
    expect(JSON.stringify(post.mock.calls[0]?.[0])).toContain(why);
  });
});
