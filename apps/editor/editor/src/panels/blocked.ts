// What the editor says when the engine's parse stopped (decision 78), or when
// the output is lost after the parse, from the code on `parse.progress`.
import type { Progress } from 'editor-contracts';

/**
 * What the page says for each code a stopped parse publishes on
 * `parse.progress` (decision 78), and for the page's own `engine_down`, where
 * only a reload helps (isoloop/web#533). The status bar says why that engine
 * stopped.
 */
export const BLOCKED_TEXT: Readonly<Record<NonNullable<Progress['blocked']>, string>> = {
  open_elsewhere: 'This file is open in another tab. Close it there to work on it here.',
  no_space:
    'Storage is full, so the parse stopped. Clearing stored files may free enough: then open the file again.',
  failed: 'The parse stopped on an error. Open the file again to start over.',
  engine_down: 'The engine stopped. Reload the page to start it again.',
};

/**
 * What the page says when an engine on the main thread threw before any file
 * was open: its `failed` record names no file (decision 85).
 */
export const NO_FILE_FAILED_TEXT =
  'The engine threw an error before a file was open. Open a file to start a parse.';

/** Why the parse stopped, or `undefined` while it hasn't. */
export function blockedText(progress: Progress | undefined): string | undefined {
  if (!progress?.blocked) return undefined;
  if (progress.blocked === 'failed' && progress.id === undefined) return NO_FILE_FAILED_TEXT;
  return BLOCKED_TEXT[progress.blocked];
}

/**
 * The engine's state in the editor's top line, which shows it as is. Only
 * `engine_down` is `stopped`: after any other code the engine still parses the
 * next file opened, with no reload.
 */
export function engineState(progress: Progress | undefined): 'waiting' | 'ready' | 'stopped' {
  if (!progress) return 'waiting';
  return progress.blocked === 'engine_down' ? 'stopped' : 'ready';
}
