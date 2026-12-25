// A page that hangs or stops never holds up the run: `runPage` comes back, with
// nothing left running, and says the page stopped. The browser is a stand-in
// whose page answers or doesn't, as each test sets it.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runPage, type Pass, type PassOptions } from './passes.ts';
import type { Snapshot } from './probe.ts';

/** What the page never answers; anything else, at once. */
const page = vi.hoisted(() => ({ hangsAt: new Set<string>(), closed: 0 }));
const { on, asked } = vi.hoisted(() => ({
  on: (what: string, value?: unknown): Promise<unknown> =>
    page.hangsAt.has(what) ? new Promise(() => {}) : Promise.resolve(value),
  /** Which of the probe's calls `fn` makes. */
  asked: (fn: unknown): string => /compareProbe\.(\w+)/.exec(String(fn))?.[1] ?? 'other',
}));

const PARSED: Partial<Snapshot> = { now: 0, opened: 1, parsed: 2, size: 1 };

vi.mock('@playwright/test', () => {
  const locator = {
    waitFor: () => on('ready'),
    focus: () => on('focus'),
    setInputFiles: () => on('open'),
    locator: () => locator,
  };
  const thePage = {
    on: () => {},
    goto: () => on('load'),
    locator: () => locator,
    getByRole: () => locator,
    keyboard: { press: () => on('keys') },
    evaluate: (fn: unknown) =>
      on(asked(fn), asked(fn) === 'snapshot' ? PARSED : asked(fn) === 'now' ? 1 : undefined),
  };
  const cdp = {
    send: (what: string) => on(what, { metrics: [], processInfo: [] }),
    detach: () => Promise.resolve(),
  };
  const context = {
    on: () => {},
    pages: () => [thePage],
    addInitScript: () => Promise.resolve(),
    newCDPSession: () => Promise.resolve(cdp),
    browser: () => ({ version: () => '1', newBrowserCDPSession: () => Promise.resolve(cdp) }),
    close: () => {
      page.closed += 1;
      return Promise.resolve();
    },
  };
  const engine = { launchPersistentContext: () => on('launch', context) };
  return { chromium: engine, firefox: engine };
});

let profiles: string;
beforeEach(() => {
  profiles = mkdtempSync(join(tmpdir(), 'hangs-'));
  page.hangsAt.clear();
  page.closed = 0;
});
afterEach(() => {
  rmSync(profiles, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const run = (pass: Pass, hangsAt: string[]) => {
  for (const what of hangsAt) page.hangsAt.add(what);
  const options: PassOptions = {
    profiles,
    settleMs: 0,
    keyMs: 10,
    crashAt: 0.5,
    memoryMs: 5,
    timeoutMs: 60,
    answerMs: 60,
  };
  return runPage({ pass, engine: 'chromium', build: 'native', mib: 1, file: 'f' }, options);
};

describe('a page that hangs', () => {
  it('stops at the parse’s limit, with the memory sampler ended', async () => {
    const started = vi.spyOn(globalThis, 'setInterval');
    const ended = vi.spyOn(globalThis, 'clearInterval');
    const out = await run('undisturbed', ['ended']);
    expect(out).toMatchObject({ stopped: true, error: 'no end to the parse in 0.06 s' });
    expect(started).toHaveBeenCalledTimes(1);
    for (const { value } of started.mock.results) expect(ended).toHaveBeenCalledWith(value);
  });
  it('ends the sampler after a parse whose CPU can’t be read', async () => {
    const started = vi.spyOn(globalThis, 'setInterval');
    const ended = vi.spyOn(globalThis, 'clearInterval');
    const reads = vi.spyOn(page.hangsAt, 'has');
    // The first reading answers and the second, after the parse, doesn't.
    let n = 0;
    reads.mockImplementation((what) => what === 'Performance.getMetrics' && (n += 1) > 1);
    const out = await run('undisturbed', []);
    expect(out).toMatchObject({ failed: true });
    for (const { value } of started.mock.results) expect(ended).toHaveBeenCalledWith(value);
  });
  it('stops at the parse’s limit though it never takes its keys', async () => {
    const out = await run('typing', ['ended', 'keys', 'snapshot']);
    expect(out).toMatchObject({ stopped: true, error: 'no end to the parse in 0.06 s' });
    expect(out.sent?.length).toBeGreaterThan(0);
  });
  it('stops when it hangs after its parse', async () => {
    for (const pass of ['scroll', 'typing', 'undisturbed'] as const) {
      // oxlint-disable-next-line no-await-in-loop -- one page at a time
      const out = await run(pass, ['snapshot']);
      expect(out, pass).toMatchObject({
        stopped: true,
        error: 'no answer from the page in 0.06 s',
      });
    }
  });
  it('isn’t measured when it hangs before it has the file: the round runs again', async () => {
    for (const what of ['arm', 'now']) {
      page.hangsAt.clear();
      // oxlint-disable-next-line no-await-in-loop -- one page at a time
      expect(await run('typing', [what]), what).toMatchObject({ stopped: false, failed: true });
    }
  });
  it('is always closed, and its profile removed', async () => {
    await run('typing', ['ended', 'keys', 'snapshot']);
    await run('scroll', []);
    expect(page.closed).toBe(2);
    expect(readdirSync(profiles)).toEqual([]);
  });
});
