// The editor's Content-Security-Policy, sent as a header on every dev and
// preview response (decision 14), since a worker gets the policy of its own
// script's response, never the page's <meta>. It's `@isoloop/vite`'s default
// with the remotes' origins in `worker-src` (Firefox checks a worker's static
// imports there, isoloop#470) and `script-src` (the loader imports each
// remoteEntry.js). Not in `connect-src`: neither remote makes requests of its
// own (the federation guide's rule), so `isolateOrigins`, which adds all three,
// isn't used.
import { devCsp } from '@isoloop/vite';

const LOADS_SCRIPTS = /^(worker-src|script-src) /;

/**
 * @param origins The remotes' origins.
 * @returns The policy, as one header value.
 */
export function editorCsp(origins: readonly string[]): string {
  if (origins.length === 0) return devCsp();
  return devCsp()
    .split('; ')
    .map((d) => (LOADS_SCRIPTS.test(d) ? `${d} ${origins.join(' ')}` : d))
    .join('; ');
}
