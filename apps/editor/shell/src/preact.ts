// The one Preact the editor remote gets, on the main thread and in a worker
// (decisions 53, 58, 60). The shell and the editor remote pin the same exact
// version (the `preact` catalog), and the editor remote shares all three as
// singletons, so it always takes this copy and no `mf:` message is printed.
// Vite records a subpath at the package root's version (decision 59), so the
// root's version stands for all three.
//
// The modules are imported statically, not with `() => import('preact')`: in
// the app's build Vite wraps a dynamic import in its preload helper, which
// looks for a CSP nonce with `document.querySelector`, and a visual isolate's
// worker has a stand-in `document` that refuses that selector, so the remote
// failed to start (found in A1, isoloop/isoloop#634). The loader entry is a
// worker module of its own, so the static imports cost nothing on the page.
// Once #634 is fixed, these go back to the guide's `() => import('preact')`.
import * as preact from 'preact';
import * as hooks from 'preact/hooks';
import * as jsxRuntime from 'preact/jsx-runtime';
import { version } from 'preact/package.json';

export const PREACT_VERSION: string = version;

/** `preact`, `preact/hooks` and `preact/jsx-runtime`, as `{ version, import }`. */
export const PREACT_SHARED = {
  preact: { version, import: () => Promise.resolve(preact) },
  'preact/hooks': { version, import: () => Promise.resolve(hooks) },
  'preact/jsx-runtime': { version, import: () => Promise.resolve(jsxRuntime) },
} as const;
