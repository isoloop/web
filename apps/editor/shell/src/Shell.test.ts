import { describe, expect, it } from 'vitest';
import { crashTitle } from './Controls.tsx';
import {
  BUILD_NAMES,
  BUILDS,
  buildHref,
  DEGRADED,
  failureText,
  forOpenFile,
  progressText,
  type Build,
} from './Shell.tsx';

const progress = { bytes: 0, lines: 0, outputBytes: 0, outputLines: 0, ms: 0, reparsedBytes: 0 };

describe('the status bar', () => {
  it('shows the lines parsed, and the share of the open file when its size is known', () => {
    expect(progressText({ ...progress, lines: 1234 }, undefined)).toBe('1,234 lines');
    expect(progressText({ ...progress, lines: 10, bytes: 250 }, 1_000)).toBe(
      '10 lines, 25% parsed',
    );
    expect(progressText({ ...progress, lines: 10, bytes: 999 }, 1_000)).toBe(
      '10 lines, 99% parsed',
    );
    expect(progressText({ ...progress, lines: 10, bytes: 1_000 }, 1_000)).toBe(
      '10 lines, 100% parsed',
    );
    // An empty file has no share to show.
    expect(progressText(progress, 0)).toBe('0 lines');
  });

  it('says why the bus keeps topics in memory, for each reason', () => {
    expect(Object.keys(DEGRADED).toSorted()).toEqual([
      'another_tab',
      'no_sync_access',
      'open_failed',
    ]);
  });
});

describe('a part that is down', () => {
  it('didn’t start, or stopped after it had', () => {
    expect(failureText('engine', false, new Error('no remote'))).toBe(
      'The engine didn’t start: no remote',
    );
    expect(failureText('editor', true, new Error('killed'))).toBe('The editor stopped: killed');
  });
});

describe('the crash control’s title', () => {
  it('says what a crash does where the part runs (decision 93)', () => {
    expect(crashTitle('engine', 'isolate')).toBe(
      'End the engine’s worker, as a crash would. Isoloop restarts it.',
    );
    expect(crashTitle('editor', 'isolate')).toBe(
      'End the editor’s worker, as a crash would. Isoloop restarts it.',
    );
    expect(crashTitle('engine', 'worker')).toBe(
      'End the engine’s worker. The page starts a new one from the last checkpoint.',
    );
    expect(crashTitle('engine', 'main')).toBe(
      'Throw an error in the engine, on the main thread. Nothing restarts it.',
    );
    expect(crashTitle('editor', 'main')).toBe(
      'Throw an error while rendering. An error boundary catches it.',
    );
  });
});

/** Where each build's page is served, as dist/ is laid out (vite.config.ts). */
const BUILT_AT: Readonly<Record<Build, string>> = {
  isoloop: '/editor/',
  native: '/editor/native/',
  'native-workers': '/editor/native-workers/',
};

describe('the build links (decision 99)', () => {
  it('name the three builds in order', () => {
    expect(BUILDS.map((b) => BUILD_NAMES[b])).toEqual(['Isoloop', 'Native', 'Native + worker']);
  });

  it('go from each build’s folder to the other two’s, with no parameters', () => {
    const table = Object.fromEntries(
      BUILDS.map((from) => [
        from,
        Object.fromEntries(
          BUILDS.filter((to) => to !== from).map((to) => [to, buildHref(from, to)]),
        ),
      ]),
    );
    expect(table).toEqual({
      isoloop: { native: './native/', 'native-workers': './native-workers/' },
      native: { isoloop: '../', 'native-workers': '../native-workers/' },
      'native-workers': { isoloop: '../', native: '../native/' },
    });
  });

  it('land in the folder each build is built to', () => {
    for (const from of BUILDS)
      for (const to of BUILDS.filter((b) => b !== from))
        expect(
          new URL(buildHref(from, to), `https://x${BUILT_AT[from]}?editor=main&read=topic`).href,
        ).toBe(`https://x${BUILT_AT[to]}`);
  });
});

/** A record of 40 lines, for file `id` or, with none, for no file. */
const of = (id?: string) => ({
  ...progress,
  ...(id !== undefined && { id }),
  lines: 40,
  bytes: 400,
});

describe('the status bar’s progress for the open file', () => {
  it('counts the open file’s record, and one that names no file', () => {
    expect(forOpenFile(of('a'), 'a', false)).toEqual(of('a'));
    expect(forOpenFile(of(), 'a', false)).toEqual(of());
    expect(forOpenFile(of('a'), undefined, false)).toEqual(of('a'));
    expect(forOpenFile(undefined, 'a', false)).toBeUndefined();
  });

  it('shows no lines yet for a file opened since the last record', () => {
    const shown = forOpenFile(of('a'), 'b', false);
    expect(shown && progressText(shown, 1_000)).toBe('0 lines, 0% parsed');
  });

  it('shows nothing for a file opened after the engine stopped for good', () => {
    expect(forOpenFile(of('a'), 'b', true)).toBeUndefined();
    // No file was open before it stopped, so its last record names none.
    expect(forOpenFile(of(), 'b', true)).toBeUndefined();
    expect(forOpenFile(of(), undefined, true)).toEqual(of());
    // The file that was open when it stopped keeps its figure.
    expect(forOpenFile(of('a'), 'a', true)).toEqual(of('a'));
  });
});
