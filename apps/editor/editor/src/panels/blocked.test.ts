import type { Progress } from 'editor-contracts';
import { describe, expect, it } from 'vitest';
import { BLOCKED_TEXT, blockedText, NO_FILE_FAILED_TEXT } from './blocked.ts';

const progress: Progress = {
  bytes: 0,
  lines: 0,
  outputBytes: 0,
  outputLines: 0,
  ms: 0,
  reparsedBytes: 0,
};
const ofFile: Progress = { ...progress, id: 'f1', size: 10 };

describe('why the parse stopped (decision 78)', () => {
  it('says nothing while the parse hasn’t stopped', () => {
    expect(blockedText(undefined)).toBeUndefined();
    expect(blockedText(ofFile)).toBeUndefined();
  });

  it('says the engine threw before a file was open when its failed record names no file', () => {
    expect(blockedText({ ...progress, blocked: 'failed' })).toBe(
      'The engine threw an error before a file was open. Open a file to start a parse.',
    );
    expect(NO_FILE_FAILED_TEXT).toBe(
      'The engine threw an error before a file was open. Open a file to start a parse.',
    );
  });

  it('says to open the file again when the failed record names a file', () => {
    expect(blockedText({ ...ofFile, blocked: 'failed' })).toBe(
      'The parse stopped on an error. Open the file again to start over.',
    );
  });

  it('says to reload for an engine that is down for good, until a record without the code (isoloop/web#533)', () => {
    expect(blockedText({ ...ofFile, blocked: 'engine_down' })).toBe(
      'The engine stopped. Reload the page to start it again.',
    );
    expect(blockedText(ofFile)).toBeUndefined();
  });

  it('says to reload for an engine that went down before any file (isoloop/web#546)', () => {
    expect(blockedText({ ...progress, blocked: 'engine_down' })).toBe(
      'The engine stopped. Reload the page to start it again.',
    );
  });

  it('keeps the other codes’ text, whatever the record names', () => {
    for (const code of ['open_elsewhere', 'no_space'] as const) {
      expect(blockedText({ ...ofFile, blocked: code })).toBe(BLOCKED_TEXT[code]);
      expect(blockedText({ ...progress, blocked: code })).toBe(BLOCKED_TEXT[code]);
    }
  });
});
