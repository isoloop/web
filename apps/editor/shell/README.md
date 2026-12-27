# Large-file editor

An editor and parser for large NDJSON files (M9, [plan](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-large-file-editor.md)), built from a shell and two Module Federation remotes. This folder is the shell; the remotes are [`../editor`](../editor/) and [`../engine`](../engine/), and the topics they share are in [`../contracts`](../contracts/). Each part starts, the page opens files (task A6), the engine parses them and answers `results.page` (tasks A1 and A3), and the editor shows their lines in its input viewer (A5a). It comes in three builds of the same remotes (task A7b): Isoloop, Native and Native + worker.

It builds on `@isoloop/*@0.3.0-next.5`, a preview with source schemes and `@isoloop/federation` (isoloop ADR 0027), and moves to `0.3.0` when it's released.

## The parts

| Part | Framework | Built with | Exposes |
| --- | --- | --- | --- |
| Shell (`editor`) | React | Vite | the page, the status bar |
| Editor remote (`editor-editor`) | Preact | Vite, `@module-federation/vite`, `@isoloop/vite` | `./Editor`, `./Editor.isolate` |
| Engine remote (`editor-engine`) | none, headless | Rsbuild, `@module-federation/rsbuild-plugin`, ES module entry | `./Engine`, `./Engine.isolate` |

Each remote exposes the same code twice: `./X` for the main thread and `./X.isolate`, the `defineIsolate` module around it.

## Where each remote runs

Set by URL parameters, with a reload:

- `?editor=main` or `?editor=isolate`
- `?engine=main` or `?engine=isolate`

Both default to `isolate`. With the editor in an isolate, `?read=topic` has it read `parse.stats` with `useTopic` from `earliest` in place of `useWatch` (`?read=watch`, the default; decisions 14 and 99). The shell hands it over as the editor isolate's `config` (`{ read }`, `EditorConfig` in `editor-contracts/values`), which a restart keeps. As an isolate, a remote loads through the `mf:` source scheme (`src: 'mf:editor/Editor.isolate'`), in a pool of its own (`editor`, `engine`). On the main thread the shell loads `./X` with Module Federation's runtime and passes its kernel as the bus.

With the engine on the main thread, the host answers `results.page` through `kernel.respond` (isoloop ADR 0030). The responder reads from `latest`, so [`src/main.tsx`](src/main.tsx) registers it as the page loads, before the editor's isolate starts and asks, and only once: the engine attaches its handler when it loads, and again after a stop and a start (`holdResponder` in `editor-contracts/bus`). A request that comes before the engine has loaded waits for it. If the engine doesn't load, the request gets no reply and times out, 5 s for a page; the status bar says why the engine didn't start.

The main thread has no sync access handle, so an engine there writes its output through a writer worker (decision 80), which keeps it in OPFS as the engine's isolate does, and reads output pages back through it. The worker's script, [`src/writer.worker.ts`](src/writer.worker.ts), is served from the shell's origin, since a worker can't start from another origin's script; it loads its code from the engine remote's `./Engine` with Module Federation's runtime. The shell reads none of the calls it passes on; the one message it builds itself is `{ failed }`, sent when the engine remote doesn't load or has no `serveWriter`. Another tab holding the output, and a full quota, stop the parse with the same messages as in the isolate. Where OPFS is missing, the output stays in memory, under the same cap.

A remote that can't start shows why in the status bar, wherever it runs, one message per part. On the main thread that's the federation runtime's error. As an isolate, the kernel restarts it three times and then marks it `failed`, and the status bar shows the last crash's message. A part that had started says it stopped rather than that it didn't start ([below](#block-and-crash)).

The shell spawns the isolates before `startParts` returns, and its stop never starts a main-thread part that loads afterwards, so an unmount and a remount right after never find an id taken or start a part twice. The shell runs under React's StrictMode, which runs each effect twice in a development build: an isolate is spawned, stopped and spawned again at once under the same id, and a main-thread part starts once, since the first run is stopped before the part has loaded. `e2e/strict-mode.spec.ts` runs on a development build of the shell and checks that the status bar and the editor still show the engine's progress, in all four mode pairs. The other specs run on the production build.

## The three builds

One code base, three builds of the same two remotes (decision 8), each at its own path:

| Build | Path | Editor | Engine |
| --- | --- | --- | --- |
| Isoloop | `/` | an isolate, or the main thread with `?editor=main` | an isolate, or the main thread with `?engine=main` |
| Native | `/native/` | main thread | main thread; its output through the writer worker |
| Native + worker | `/native-workers/` | main thread | a worker of the page's own |

`vite build --mode native` and `--mode native-workers` build them into `dist/native/` and `dist/native-workers/` ([`vite.config.ts`](vite.config.ts)), after the Isoloop build, which empties `dist/`. The URL parameters above apply to the Isoloop build only. What runs on which thread in each build, and how the Isoloop build starts, is drawn in [`../architecture`](../architecture/), checked against [`src/threads.ts`](src/threads.ts), the table of the threads each build starts. The tab titles are "Large-file editor", "Large-file editor (Native)" and "Large-file editor (Native + worker)", each followed by " · Isoloop", as every app here is (`unindexed` in `shared/search.ts`).

The header's build switch, "Build", names the three builds: the current one as text with `aria-current="page"`, the other two as links (decision 99). The status bar's "Build:" names the current one only. Each link is relative, to the other build's folder (`./native/` from the Isoloop build, `../` and `../native-workers/` from Native), so the three builds stay together wherever they're served, and carries none of the page's parameters, since the native builds read none (`buildHref` in [`src/Shell.tsx`](src/Shell.tsx)).

The native builds have no kernel, no bus and no watchers (decision 68). The engine's parse loop runs with no bus (`driveEngine` in the engine remote), and the page keeps what the topics would carry in a plain store ([`src/native/store.ts`](src/native/store.ts)): the newest progress and stats, the last 1,000 errors, and the newest checkpoint. The editor mounts on that store with `mountNativeEditor` from `./Editor`, and reads it with no watchers. The file's id and size, `outputLines`, `outputBytes` and `planId` on progress, the file's id on each error, and the limit of a file's first 100 errors come from the same code as in the Isoloop build, so the editor shows the same.

- **Native** loads `./Editor` and `./Engine` on the main thread with Module Federation's runtime, and calls `driveDefaultEngine` from `./Engine`. The main thread has no sync access handle, so the engine writes its output through the writer worker, as with `?engine=main` (decision 80), and another tab's hold and a full quota give the same messages.
- **Native + worker** loads `./Editor` on the main thread, and starts the engine in a hand-written worker, [`src/engine.worker.ts`](src/engine.worker.ts), served from the shell's origin as the writer worker's script is. It loads `./Engine` with Module Federation's runtime and runs its `serveEngine`; the page talks to it over `postMessage` (`engineClient` in `editor-contracts/engine-port`), and each slice's state is one message. The worker has sync access handles, so the engine writes its output to OPFS itself.

The native shells carry no Isoloop code. A native build fails when a module of any `@isoloop/*` package is in it or in its workers ([`scripts/no-isoloop.ts`](scripts/no-isoloop.ts)), as happens when a file imports a value from `editor-contracts` in place of `editor-contracts/values`. `scripts/check-builds.ts` then checks the built files as the last step of `pnpm build`. The remotes are the same in every build, so the `./Editor` and `./Engine` a native page loads still carry `@isoloop/*` code (`@isoloop/bus` and `@isoloop/protocol`) and Zod, for the topic definitions in `editor-contracts` that their bus wiring uses. The native page loads both and builds the topics' schemas with them, but never publishes or reads a topic. The [results](comparison/results/README.md#scripts-and-the-topics-code-in-the-native-pages) give their sizes. Splitting them out would need a new expose.

The page's scripts can't reach the kernel in any published build. The comparison of the three builds ([`comparison/`](comparison/README.md), [results](comparison/results/README.md)) makes one more, `pnpm build:compare`, for its pass on `useWatch` and `useTopic`: the Isoloop build with the kernel's inspection feed opened to the page ([`src/compare-feed.ts`](src/compare-feed.ts)). It goes under `node_modules/`, never in `dist/`, and [`scripts/check-builds.ts`](scripts/check-builds.ts) fails the build when anything in `dist/` has that opening.

"Generate logs" and "keep for later" need the kernel: the generator is an isolate, and a keep is a request on the bus. The native builds don't offer them, and the files panel says so for the generator; the files the Isoloop build generated or kept are in the same OPFS, so they're listed and open there. Each native tab holds the same Web Locks for the file it has open as an Isoloop tab, since a tab of any build removes the output that no tab holds.

## Block and crash

In the page's header, each part has two controls (decisions 12, 93, 95 and 97): **Block for 3 s** busy-loops the part on the thread it runs on, and **Crash** crashes it. Both wait until the part is up.

- **Block, in the Isoloop build:** the shell publishes `part.block` (`{ part }`, memory, the last record only), and each part reads it from `latest` and busy-loops in its handler, in its isolate or on the main thread under `?engine=main` and `?editor=main`. A part that restarts never blocks on a record from before. In the native builds the page calls the part directly: the engine's worker takes a `block` call over `postMessage` (`editor-contracts/engine-port`), and a part on the main thread blocks the page.
- **Crash, in an isolate:** The crash control ends a part's worker with `kernel.inspect().kill(id)`. `kernel.inspect()` is `@experimental` and may change before it's stable. The kernel restarts the part with its default rule: the engine resumes from `parse.checkpoint`, and the editor comes back with its watched values. The fourth crash in a row fails the part; a crash after a run of 60 s or more counts as the first again. The failed editor shows the kernel's fallback, whose Retry starts it again; the engine has no surface, so it stays down until a reload. The page then says so on `parse.progress`, with `blocked: 'engine_down'` ([`src/engine-down.ts`](src/engine-down.ts)), so the editor doesn't leave a count of part of the file in view ([isoloop/web#526](https://github.com/isoloop/web/issues/526)).
- **Crash, native + worker:** the page ends the engine's worker and starts a new one by the kernel's same rule, 250 ms, 500 ms, then 1 s later ([`src/native/restarts.ts`](src/native/restarts.ts)). A worker error and an engine remote that doesn't load take the same path. The new worker gets the plan and its `planId`, then the file, from the last checkpoint if it's that file's. Pages waiting for the old worker fail, and the viewer asks again. After the fourth crash in a row the page's store says `engine_down`, as in the Isoloop build.
- **Crash, an engine on the main thread** (`?engine=main`, plain native): the engine throws through its queue at once, so the parse stops with `failed` and nothing restarts it. Opening the file again starts over. A crash before any file is open publishes `failed` with no file `id`, and the editor says the engine threw before a file was open; opening a file then starts a parse.
- **Crash, an editor on the main thread** (`?editor=main`, both native builds): it throws while rendering, and an error boundary around its mount shows why. A reload brings it back.

**A crash of the bus worker,** in the Isoloop build: the kernel restarts the bus, but the topics are kept in memory, so they start again empty. The page publishes the open file and the query again ([`src/publish-again.ts`](src/publish-again.ts)), and the engine its progress, counts, errors and checkpoint, so a part that crashes later finds them ([isoloop/web#517](https://github.com/isoloop/web/issues/517)). The newest file and query go out, never ones they replaced: a file opened or a query typed while no bus runs reaches the new bus after them. A running parse carries on, and a stopped one stays stopped. When the engine is down for good, the page says so again on the new bus. The status bar can say "Engine starting" for a moment. Limits:

- The fourth crash of the bus in a row leaves it down, and nothing goes between the page and its parts until a reload.
- An engine that is down for good can't send its state again, so the summary goes back to "No counts yet", and an editor that restarts then has no error list.
- An engine that restarted has only the errors it reported itself, not those from before its checkpoint. If the bus crashes after that, and then the editor, the error list lacks the earlier ones, while the summary still counts them.
- A query that the bus took from the editor's isolate, but that the page hadn't heard when the bus crashed, isn't published again. The running engine has it; an engine that crashes later gets the query before it.

The status bar counts the engine's restarts once there is one, and says "The engine stopped: …" or "The editor stopped: …" when a part that had started is down for good. When the crash control caused the part's last crash, the reason is "the crash control ended its worker", in the Isoloop build and in native + worker. Any other crash shows its own message.

## Opening files

The page opens a file three ways, and each publishes it on `file.opened` with a fresh id (`newFileId`):

- **Drop or pick one.** Its `File` goes on the bus as a handle, never its bytes (decision 9); the engine reads it where it is. A reload loses it, as memory topics don't survive one (decision 27), and the page says so.
- **Generate one,** 1 to 200 MiB from a seed, in the generator isolate ([`../generator`](../generator/)), which writes it to OPFS, or to memory where OPFS is missing. Before it writes to OPFS, the page checks `navigator.storage.estimate()` and refuses with the space needed and the space left (decision 29). The same size and seed give the same file, so one already stored is opened, not made again: the page reads `editor/files/` again just before, since another tab may have made it since and have it open.
- **Reopen a stored one** from `editor/files/`, after a reload too, with a fresh id. `file.opened` carries its `path`.

**"Keep for later"** (decision 84) asks the engine on `file.keep` to copy a dropped file, or one generated to memory, into `editor/files/`. The engine does it in its worker, and the file is then listed by the name it was opened with, and opens again after a reload. The page says why when it can't: no space, no storage, the file is no longer open, or the copy failed, such as for a name the browser refuses (a backslash in Chromium, past 255 bytes in WebKit). The button waits until the engine listens ([`src/engine-ready.ts`](src/engine-ready.ts)): the engine reads `file.keep` from `latest`, so a request sent while it starts, or restarts after a crash, would never reach it. The engine's start record on `parse.progress`, sent after it subscribes, says it's there. The page waits 30 s plus 250 ms a MiB for the answer, and fails the keep at once when the engine crashes, removing what the copy left. It's offered only with OPFS and the engine in an isolate: under `?engine=main` the engine couldn't copy the file and would answer `no_opfs`, since the main thread has no sync access handle and the writer worker takes only the output.

"Clear stored files" empties `editor/files/` and the engine's output in `editor/output/`, except what a tab has open: its stored file and its output stay, and the page names them (a kept file by the name it was opened with).

The generator and "keep for later" write a file under a part name, `part-<id>-<name>`, and rename it once whole (a kept file's part takes the name it was opened with, so the part is as long as the kept name), so the page never lists a file cut short. A part is never listed.

Which files are in use is told by Web Locks ([`src/locks.ts`](src/locks.ts)). A tab holds `editor-open:<id>` for the file it has open, and shares `editor-file:<path>` for a stored one, until it opens the next. It takes a kept or generated file's lock before the file is written, since its name is known in advance, so "clear stored files" in another tab never removes it between the rename and the open; a stored file gone before its lock was taken isn't opened. The browser lets go of both when the tab closes or crashes. At start, each tab removes the output files in `editor/output/` and the part files in `editor/files/` whose id no tab holds (decision 77), so what closed or crashed tabs left goes; so does "clear stored files", and a failed generation or keep removes its part, trying for about 5 s while the killed worker still holds it. A generator killed mid-write is restarted by the kernel, and writes the file again once the dead worker lets go of its handle. An engine that restarts keeps its tab's locks, and resumes on its output. Sync access handles can't tell this: the engine opens one only while it reads or writes (decision 30).

Without OPFS (decision 28) the stored files, their controls and "keep for later" are hidden, and the generator offers only the sizes that fit in memory: 1, 10 and 60 MiB.

The file controls show one view at a time, picked with the switch they start with: **Open**, with the file picker and the stored files, and **Generate**, with the generator (on the native builds, a note that generating needs the Isoloop build). Open shows first, and generating doesn't switch views. You can drop a file on the controls in either view, and the line naming the open file shows in both.

## The page's look

The page has the plant and markets dashboards' layout and colours, and is dark only, as they are. From the top: `ui`'s fixed-dark bar back to the site (with the Devtools switch on the Isoloop build), a header, the metrics strip, the file controls, the editor and the status bar. The header holds the title, the build switch, the layout switch and the block and crash controls. The file controls are one compact row that wraps, showing the Open or the Generate view, so the editor's query box sits near the top.

The dashboards keep their colours in their own `page.css`, with no shared file, so [`src/page.css`](src/page.css) repeats the values it needs. It also sets `ui`'s colour tokens on the page's root. The editor remote's styles read those tokens, so they take the same colours in an isolate's surface and on the main thread.

The editor shows the query box above its two viewers. Over 1100 px the viewers sit side by side, and the header's "Layout" switch ("Side by side", "Stacked") puts them one above the other; at 1100 px and under, where the dashboards change layout too, they always stack and the switch is hidden. The choice lasts until the page reloads, and the build links don't carry it. The shell sets one property on the editor's surface, `--editor-columns`: the columns of the editor remote's grid, two equal ones side by side, none (the remote's default, one column) stacked. Custom properties inherit into an isolate's shadow root, so the same rule reaches the editor in an isolate and on the main thread (the editor remote's README, "Layout").

## The metrics strip

Under the header, the same code on the main thread in every build (decision 94, [`src/metrics/`](src/metrics/)), read again every 500 ms:

- **Frame rate**, the frames in the last second, and the **longest frame gap** between two frames in the last 10 s, from `requestAnimationFrame`.
- **Input latency**, the median time from a `pointerdown`, `keydown` or `input` event to the frame after it, over the last 10 s.
- **Parse time**, on the page's clock: from the first progress record the page hears for a file to the one that says the parse reached the file's end. It runs while the parse does, holds its figure at a record that says the parse is blocked, counts that time once the parse runs on, and starts again for another file. It also holds, at the last record the page heard, once the status bar says the engine stopped for good, as after its fourth crash in a row.
- **Parsed**, the bytes parsed of the file's size, and **Parsed again**, the bytes parsed a second time after an engine restart, from the progress record (`parse.progress` in the Isoloop build, the page's store in the native ones). A restarted engine's first record names no file, so both keep the figure they had.

The three parse figures are the open file's. Opening another file sets them to "—" until its first progress record. After the engine stopped for good, a file opened since gets none, so they stay "—" until a reload.

Whole numbers for fps and ms; one decimal for seconds and MiB; whole KiB, rounded up, under 1 MiB, as the file list shows sizes ([`src/metrics/strip-text.ts`](src/metrics/strip-text.ts)). Each figure carries its raw value on `data-value` (ms, bytes, frames), and "Parsed" its file size on `data-size`, for the specs and the bench runner. With the editor in an isolate, the strip also says which hook reads `parse.stats`. It holds no Isoloop code, so the native builds carry it too.

## The status bar

The current build's name, and where each part runs; the engine's lines parsed and the share of the open file, from `kernel.watch` on `parse.progress` (the page's store in the native builds); why the bus keeps its persistent topics in memory, from the kernel's `bus:durability_degraded`, when it does (listened to from the task the kernel is made in, so the one-time event is never missed); the count of `mf:` warnings from this page's own workers; the engine's restarts after a crash; and why a part didn't start, or stopped after it had. The lines and the share are the open file's: before its first progress record the bar shows 0 lines, and a file opened after the engine stopped for good gets none, so the bar shows only why the engine stopped.

## Shared Preact

The editor remote shares `preact`, `preact/hooks` and `preact/jsx-runtime` as singletons. The shell gives it Preact on the main thread, and the worker's loader entry ([`src/mf-loader.ts`](src/mf-loader.ts)) gives it Preact in a worker, both from [`src/preact.ts`](src/preact.ts). The shell and the editor remote pin the same exact version (the `preact` catalog), so the remote always takes that copy and the loader prints no `mf:` warning. The status bar counts any it does print, and the smoke spec fails on one. The warnings reach the page on a BroadcastChannel, which every tab of the origin can hear, so its name holds an id the page makes at each load ([`src/page-id.ts`](src/page-id.ts)). The id goes to the worker in the `mf` scheme's `data`: the shell wraps the data `mfSource` made as `{ page, mf }` ([`src/kernel.ts`](src/kernel.ts)), and the loader entry takes the id out and passes the rest to `defineMfLoader`'s loader as it came. The kernel sends a scheme's data with every load, so a restarted worker gets the id again. Only the count needs this: without it, the loader entry's default export is `defineMfLoader(...)` itself, as in the guide. `e2e/mf-messages.spec.ts` checks it with two tabs.

`src/preact.ts` imports the three modules statically. Written as `() => import('preact')`, Vite wraps the import in its preload helper, which calls `document.querySelector` to look for a CSP nonce; a visual isolate's worker has a stand-in `document` that refuses that selector, so the editor failed to start (isoloop/isoloop#634). Once that is fixed, it goes back to the guide's form.

## The Content Security Policy

Sent as a header on every dev and preview response ([`csp.ts`](csp.ts)), since a worker gets the policy of its own script's response, not the page's `<meta>`. It's `@isoloop/vite`'s default with the remotes' origins in `worker-src` and `script-src`. Neither remote makes requests of its own, so they're not in `connect-src`. GitHub Pages can't send headers, and the built pages carry no policy tag, so on the live site the pages and their workers run with no policy. The native builds don't use `@isoloop/vite`. Their pages get the same header in preview because one preview server, run with the Isoloop build's config, serves all three builds. A host that sends headers needs the same policy on `/native/` and `/native-workers/`.

## Running it

```sh
pnpm dev      # builds both remotes, serves them on :4800 and :4801, and the shell's dev server on :4797 (the Isoloop build only)
pnpm build    # both remotes, then the shell's three builds, then checks the native ones carry no Isoloop code and none opens the inspection feed
pnpm preview  # the built remotes and the built shell, on the same ports: the Isoloop build at /, the native ones at /native/ and /native-workers/
pnpm e2e      # the smoke, strict-mode, `mf:` messages, start-failure, engine, open-files, viewer, storage-full, native, strip and architecture-diagram specs on Chromium, Firefox and WebKit (WebKit in a persistent profile, and one spec in a temporary session, which has no OPFS)
pnpm test     # unit tests
```

The `-load` projects (`pnpm e2e --project=chromium-load`) run the `*.load.spec.ts` specs, which time things under load: how long a scroll takes to show its lines while a 200 MB file is parsed, its median against a 250 ms budget, doubled on CI (`PERF_BUDGET_SCALE`). CI runs them alone, one test at a time.

The E2E specs, except `e2e/diagrams.spec.ts`, run against the build that ships, and act through the page's own controls: they open files with the file input or by dropping a file made in the page on the Files region (`e2e/drop.ts`; the viewer's largest is 200 MB, built in 1 MB pieces), type queries into the query box, and crash parts with the Crash controls. Where a test needs a moment or a fault the controls can't give, it adds a script of its own to the page or to a remote's entry, as `e2e/held.ts` does to hold the engine at an open of its output file while the Crash control is pressed. `e2e/crash.spec.ts` and `e2e/block.load.spec.ts` run in all three builds and under `?engine=main` and `?editor=main`. The engine spec crashes the engine mid-parse, with a 100 MB file and the Crash control pressed while the status shows 5% to 60% parsed, and once during a block; it crashes it again while an open of its output file is in flight (isoloop/web#462), and while the worker holds that file, and holds the output file from a second tab to see the editor say so. The crash spec crashes native + worker's engine in those two states too, with the open in flight during a block. The second-tab test and the storage-full spec run with the engine in its isolate and on the main thread. For the second tab's hold a spec needs the next file's id before the page opens the file, so an init script replaces `crypto.randomUUID`, which `newFileId` calls, to hand out the id the test sets. The storage-full spec sets the quota on Chromium through the DevTools protocol (`Storage.overrideQuotaForOrigin`), and on Firefox by launching its own browser with the `dom.quotaManager.temporaryStorage.fixedLimit` preference. WebKit skips it: a test has no way to set its quota. `e2e/bus-crash.spec.ts` throws in the bus's worker, which no control on the page does, alone and with a crash of the engine or the editor, and holds the new bus back while it opens a file and types a query. A few cases have no control on the page, so no E2E spec runs them, and unit tests cover them: the generator killed mid-write, the error list's note when the topic no longer holds the file's first errors, a refused query publish, no error reported twice when the engine crashes just after reporting one, and the checkpoint never moving back after two crashes in a row. `e2e/diagrams.spec.ts` tests the [architecture diagrams](../architecture/): the repo's files, and the same pages after the site's diagram build (`apps/site/build/diagrams.ts`) has rewritten them for its policy. `e2e/strict-mode.spec.ts` runs against a second build of the shell, made with `NODE_ENV=development` and served on :4802, so React runs each effect twice.

`VITE_EDITOR_REMOTE` and `VITE_ENGINE_REMOTE` at build time point the shell at remotes served elsewhere (base URLs ending in `/`); the CSP follows them. Each is trimmed; unset, empty or only spaces, it falls back on its local port. The site's deploy (`deploy.yml`) points them at `examples/editor/remotes/editor/` and `examples/editor/remotes/engine/` under its Pages URL, where `scripts/assemble-site.sh` copies the remotes, so the remotes are same-origin there.
