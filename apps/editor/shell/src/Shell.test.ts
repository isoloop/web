import { describe, expect, it } from 'vitest';
import { crashTitle } from './Controls.tsx';
import { DEGRADED, failureText, progressText } from './Shell.tsx';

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
      "The engine didn't start: no remote",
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
