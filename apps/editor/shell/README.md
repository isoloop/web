# Large-file editor

An editor and parser for large NDJSON files (M9, [plan](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-large-file-editor.md)), built from a shell and two Module Federation remotes. This folder is the shell; the remotes are [`../editor`](../editor/) and [`../engine`](../engine/), and the topics they share are in [`../contracts`](../contracts/). Each part starts, the engine parses a file published on `file.opened` and answers `results.page` (tasks A1 and A3), and the editor shows the file's lines in its input viewer (A5a). Opening files from the page comes with A6.

It builds on `@isoloop/*@0.3.0-next.2`, the first preview with source schemes and `@isoloop/federation` (isoloop ADR 0027), and moves to `0.3.0` when it's released.

## The parts

| Part | Framework | Built with | Exposes |
| --- | --- | --- | --- |
| Shell (`editor`) | React | Vite | the page, the status bar |
| Editor remote (`editor-editor`) | Preact | Vite, `@module-federation/vite` | `./Editor`, `./Editor.isolate` |
| Engine remote (`editor-engine`) | none, headless | Rsbuild, `@module-federation/rsbuild-plugin`, ES module entry | `./Engine`, `./Engine.isolate` |

Each remote exposes the same code twice: `./X` for the main thread and `./X.isolate`, the `defineIsolate` module around it.

## Where each remote runs

Set by URL parameters, with a reload:

- `?editor=main` or `?editor=isolate`
- `?engine=main` or `?engine=isolate`

Both default to `isolate`. As an isolate, a remote loads through the `mf:` source scheme (`src: 'mf:editor/Editor.isolate'`), in a pool of its own (`editor`, `engine`). On the main thread the shell loads `./X` with Module Federation's runtime and passes its kernel as the bus.

A remote that can't start shows why in the status bar, wherever it runs, one message per part. On the main thread that's the federation runtime's error. As an isolate, the kernel restarts it three times and then marks it `failed`, and the status bar shows the last crash's message.

The shell spawns the isolates before `startParts` returns, and its stop never starts a main-thread part that loads afterwards, so an unmount and a remount right after never find an id taken or start a part twice. Whether a respawned isolate keeps its bus connection is the library's side, which has a known fault; see "Not yet".

## Shared Preact

The editor remote shares `preact`, `preact/hooks` and `preact/jsx-runtime` as singletons. The shell gives it Preact on the main thread, and the worker's loader entry ([`src/mf-loader.ts`](src/mf-loader.ts)) gives it Preact in a worker, both from [`src/preact.ts`](src/preact.ts). The shell and the editor remote pin the same exact version (the `preact` catalog), so the remote always takes that copy and the loader prints no `mf:` message. The status bar counts any it does print, and the smoke spec fails on one.

`src/preact.ts` imports the three modules statically. Written as `() => import('preact')`, Vite wraps the import in its preload helper, which calls `document.querySelector` to look for a CSP nonce; a visual isolate's worker has a stand-in `document` that refuses that selector, so the editor failed to start (isoloop/isoloop#634). Once that is fixed, it goes back to the guide's form.

## The Content Security Policy

Sent as a header on every dev and preview response ([`csp.ts`](csp.ts)), since a worker gets the policy of its own script's response, not the page's `<meta>`. It's `@isoloop/vite`'s default with the remotes' origins in `worker-src` and `script-src`. Neither remote makes requests of its own, so they're not in `connect-src`. GitHub Pages can't send headers, so on the live site the workers will run with no policy.

## Running it

```sh
pnpm dev      # builds both remotes, serves them on :4800 and :4801, and the shell's dev server on :4797
pnpm build    # both remotes, then the shell
pnpm preview  # the built remotes and the built shell, on the same ports
pnpm e2e      # the smoke, start-failure, engine and viewer specs on Chromium, Firefox and WebKit (WebKit in a persistent profile)
pnpm test     # unit tests
```

The `-load` projects (`pnpm e2e --project=chromium-load`) run the `*.load.spec.ts` specs, which time things under load: how long a scroll takes to show its lines while a 200 MB file is parsed, its median against a 250 ms budget, doubled on CI (`PERF_BUDGET_SCALE`). CI runs them alone, one test at a time.

The E2E specs run against a build made with `VITE_EDITOR_E2E=1` (`playwright.config.ts` sets it), which puts the kernel and the topics on `globalThis.editorE2E`, since the page has no controls for what the specs need yet. The engine and viewer specs publish generated files on `file.opened`, each with a fresh id from `newFileId()` (the viewer's largest is 200 MB, built in 1 MB pieces). The engine spec also kills the engine's worker through `kernel.inspect()`, and holds the output file from a second tab to see the editor say so. A7 removes the hook. Other builds leave it out.

`VITE_EDITOR_REMOTE` and `VITE_ENGINE_REMOTE` at build time point the shell at remotes served elsewhere (base URLs ending in `/`); the CSP follows them. Each is trimmed; unset, empty or only spaces, it falls back on its local port.

## Not yet

- The engine on the main thread can't answer `results.page` requests yet. A main-thread part gets the kernel through `fromKernel` (`editor-contracts/bus`), whose `respond` answers nothing until the kernel has its own `kernel.respond` (isoloop ADR 0030), which the main-thread build wires in (A7).
- React's StrictMode. On `@isoloop/*` 0.3.0-next.2, an isolate stopped and spawned again at once under the same id sometimes never receives `parse.progress`, or its own progress never arrives (isoloop/isoloop#648). StrictMode does exactly that in a development build, so the shell doesn't use it yet. Production builds run the effect once. The remount is covered by unit tests on a kernel that keeps ids as the host does, not yet in a browser.
