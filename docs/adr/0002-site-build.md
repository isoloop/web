# ADR 0002: How the site is built

- **Status:** Accepted
- **Date:** 2026-11-14
- **Amended:** 2026-11-14, by ADR 0003 (decision 1) and for the approved design (decisions 2, 3, 4, 7 and 11; see [the amendment](#amended-for-the-approved-design-2026-11-14)); 2026-11-18, the landing page refined (decisions 3 and 7; see [the amendment](#amended-the-landing-page-refined-2026-11-18)); 2026-11-19, by [ADR 0005](0005-page-navigation-and-status-marks.md) (`/features/` in tabs, opened by sticky notes; the step tabs shared by all three long pages; the Experimental pill); 2026-11-20, by [ADR 0006](0006-docs.md) (decision 12: `markdown-it` behind our own interface, highlighting by our own tokenizer; Proposed); 2026-11-21, the examples hub with live examples (decisions 4 and 5; see [the amendment](#amended-the-examples-hub-with-live-examples-2026-11-21); Proposed); 2026-11-21, the security policy on Pages (decision 8; see [the amendment](#amended-the-security-policy-on-pages-2026-11-21); Proposed); 2026-11-22, search metadata (decisions 8 and 9; see [the amendment](#amended-search-metadata-2026-11-22); Proposed); 2026-11-22, when the site job runs (decision 11; see [the amendment](#amended-when-the-site-job-runs-2026-11-22); Proposed); 2026-11-24, benchmarks and alternatives (decisions 2, 3 and 7; see [the amendment](#amended-benchmarks-and-alternatives-2026-11-24); Proposed); 2026-11-24, plain JavaScript work on `/benchmarks/` (decisions 2 and 7; see [the amendment](#amended-plain-javascript-work-on-benchmarks-2026-11-24); Proposed); 2026-12-24, an app's diagrams (decision 6; see [the amendment](#amended-an-apps-diagrams-2026-12-24); Accepted); 2026-12-24, exporting a diagram (decision 8; see [the amendment](#amended-exporting-a-diagram-2026-12-24); Accepted); 2026-12-25 (decisions 5 and 7: a block may name the commits it was measured at; see [the amendment](#amended-figures-measured-on-an-untagged-build-2026-12-25); Accepted); 2026-12-27, the editor's diagrams page (decisions 2 and 11; see [the amendment](#amended-the-editors-diagrams-page-2026-12-27); Proposed)
- **Answers:** what `apps/site` is built with, which pages it has, what may run on them, how it shows the examples and the library's diagrams, and what its copy may claim. Where it lives and how it deploys is [ADR 0001](0001-what-this-repo-is.md); its look is [ADR 0003](0003-design-system.md).

## Context

The site is Isoloop's front door, for a developer evaluating Isoloop. For now it has three parts: a landing page, a "how it works" page and the examples hub. The docs (getting started, adapters, the bus guide, "What Isoloop can't hide", the API reference) come in M4.

The forces:

- **The pages are content.** Text, two tables, diagrams, cards and links. Only one part runs code that matters: the live `basic` example.
- **Practise what the hosting guide asks.** The guide recommends `script-src 'self'`, with no inline scripts. Pre-boot checks are same-origin files (examples #70).
- **GitHub Pages sends no headers.** A `<meta>` CSP covers only the page that carries it. A worker takes its policy from its own response headers, so on Pages the workers run without one.
- **The cost belongs on the page.** Isoloop costs CPU, memory and start-up time for what it gives. A front page that runs a heavy dashboard for every visitor, phones included, would contradict its own table. Basic runs three workers plus the bus. The plant at `matched` runs 10 plus the bus.
- **The positioning is fixed.** Isoloop is a complete toolchain (containment, restart and catch-up, a bus with retention, replay and durable history, placement as a switch, with the libraries teams already use). It is not pitched as faster than native, and the cost is stated plainly.
- **Own the stack.** Every dependency is one we could replace, behind an interface we own.
- **The docs engine isn't chosen yet.** M4 will pick it. Whatever it is, it has to render into this site's shell.

## Decision

### 1. Vite, plain HTML and CSS

- **A Vite 8 multi-page app** in `apps/site`. Each page is an `index.html` with its own CSS.
- **No UI framework and no CSS framework.** Header, footer and shell come from `packages/ui` (ADR 0003).
- **No templating library.** The build-time work is our own code, run as Vite plugins inside this repo:
  - including the header and footer partials (ADR 0003)
  - building the hub from `example.json` files (decision 5)
  - copying the library's diagrams (decision 6)

  Together they should come to about 100–200 lines, each with unit tests. When the M4 docs engine arrives, the partials plugin may become part of it.
- **The `base` path is set in config,** so moving the site is a one-line change.

#### Amended by ADR 0003 (2026-11-14)

The markup is reused (header, bar, footer, cards, tables, head tags) and much of it comes from data (`example.json`, the device table). So decision 1 now reads:

- **No framework code in the browser.** No page ships Preact, React or any UI framework's JS.
- **Preact at build time only.** Components and site pages are Preact `.tsx`, rendered to static HTML by our Vite plugins through one function of ours, `render(node): string` (`ui/render`), the only file that imports `preact-render-to-string`.
  - Each page (`apps/site/pages/home.tsx`, `how-it-works.tsx`, `examples.tsx`, `404.tsx`) has a one-line `index.html` stub, so Vite's multi-page build, CSS bundling and asset hashing stay as they are.
  - Data comes in as typed props, and Preact's escaping covers all content.
- **Our plugins stay,** now calling `render()`: pages and components (from `ui/vite`, [ADR 0003](0003-design-system.md)), the hub, the diagrams.
- **Still no CSS framework and no template library.**

### 2. Pages

| Path | Page |
| --- | --- |
| `/` | Landing (decision 3) |
| `/how-it-works/` | The core diagrams with short text (decision 6) |
| `/examples/` | The hub (decision 5) |
| `/404.html` | Not found, with links to the three |

Until the first `site-v*` tag, `/` is a plain placeholder pointing at the examples and GitHub (ADR 0001).

### 3. The landing page

In this order:
1. **Hero:** one line on what Isoloop is, three points (containment and restart; a bus with retention and replay; placement as a switch, with React, Preact or vanilla). The main action is "Open the plant dashboard live". Secondary links: how it works, GitHub.
2. **Live demo:** basic, embedded (decision 4).
3. **What it gives:** the behaviour table, condensed (block, crash, restart, persistence; native against Isoloop).
4. **What it costs:** the device table, copied and labelled (decision 7).
5. **Limits:** a short "What Isoloop can't hide" list (sync layout, `window` and `document` globals, drag and drop). M4 expands it into a page.
6. **How it works:** the runtime topology diagram, linking the full page.
7. **Examples:** cards for basic, plant and markets, linking the hub.
8. **Install:** `@isoloop/*@next`, labelled "before 0.1, the API may change".
9. **Footer:** GitHub, the ADRs, the licence.

### 4. What runs live, and what doesn't

- **Only basic runs on the site.** It's an `<iframe loading="lazy">` of `/examples/basic/?embed=1`, from the same build and origin, below the hero. Browsers it doesn't support get basic's own plain-HTML notice.
  - `?embed=1` hides basic's header bar (ADR 0003) and outer margins, so the landing page doesn't show a header inside a header.
  - Basic's theme follows the site's live, without a reload (decision 8). Its isolates' styles use the token custom properties, which inherit into their shadow-DOM surfaces.
  - Basic's own E2E covers embed mode and a live theme switch.
- **Plant and markets are cards** with a screenshot and an "Open live" link to the full page. They're never embedded. They're desktop-sized dashboards, and running them for every visitor would contradict the cost table.
- **The site imports no `@isoloop/*` package.** The live demo is basic itself, not a copy written for the site.

### 5. The examples hub

- **Each app holds an `example.json`:** title, one line, result line with the tag it was measured at, links (live, source, results, architecture where there is one), and a screenshot path.
- **The site validates them at build time** with a `zod` schema in `apps/site` (`zod` is already in the catalog), and writes `/examples/` from them. A bad or missing file fails the build, with an error that names the file and the field.
- **A new example joins the hub** by adding its `example.json`, in the same PR as the app.
- **Screenshots come from `pnpm screenshots`:** a Playwright script that opens each app at a fixed state (for example the plant at 10 s, `matched`) and writes a WebP next to its `example.json`. It's run by hand when an app changes, and the images are committed. It's not in CI, because the dashboards' live data makes images differ from run to run.

### 6. The library's diagrams

- **Where they come from:** the core diagrams live in `isoloop/isoloop` under `docs/diagrams/`, with their drift test against the code (ADR 0001, decision 1). The site's build fetches that folder at the sha pinned in `apps/site/library.lock`:
  - in CI, a sparse checkout of `isoloop/isoloop` at that sha
  - locally, `pnpm --filter site fetch-library`
- **Bumping the pin** is a site PR.
- **The pin must be on the library's `main`.** CI fails if the sha isn't reachable from `isoloop/isoloop`'s `main`, so only diagrams that passed the drift test there reach the site, never a commit from an open or abandoned PR.
- **On the page:** `/how-it-works/` gives each diagram a short text and its rendered Archify page in an `<iframe loading="lazy">`, with a link to open it full size.
  - The diagrams follow the site's theme live (decision 8). The Archify viewer styles from `<html data-theme>` but reads its theme only on load, so the diagrams plugin adds the theme script from `packages/ui` to each copied page. The script also keeps the viewer's own `archify-theme` key in step.
  - The order: runtime topology → placement → bus publish → isolate lifecycle → restart (own worker) → restart (pool) → bus crash and reattach.
  - The page shows the sha the diagrams were drawn from.
- **The viewers' scripts are external files,** as for the plant's architecture pages, so they run under the CSP.

### 7. Measurements

- **Figures are copied, labelled and linked.** The landing page's device table is copied from the plant's comparison results and labelled "measured at `plant-v0.1.0`, November 2026". It links to the full results.
- **The results behind a tag don't change,** so a labelled copy can't silently go stale. Newer measurements mean a new tag and a new label.
- **Every row stays,** including the older iPhone, where native does as well as Isoloop or better.

### 8. What may run, and what may be loaded

- **Every page carries `<meta http-equiv="Content-Security-Policy" content="default-src 'self'">`.** That means no inline scripts, no inline styles and no `data:` URLs. Vite's `build.assetsInlineLimit` is `0`, so no asset is inlined.
- **Every request is same-origin.** No CDNs, web fonts, analytics, embeds from other sites, or tracking pixels.
- **JS only enhances the pages.** It comes as module files: the theme toggle, copy buttons on code, the diagram viewers. Every page reads correctly without JS, except the live demo, whose notice says so.
- **The theme is kept in `localStorage`, not cookies.** One small classic script from `packages/ui` (ADR 0003) sits in every page's `<head>`, on the site, the hub, basic and the copied diagrams:
  - Before first paint it sets `<html data-theme>` from `localStorage['isoloop-theme']`, falling back to the system setting.
  - It listens for `storage` events and system theme changes. The site's toggle writes the key once, and the page and every same-origin iframe switch in place, with no reload.
  - Every read and write is guarded, since storage can throw in blocked or sandboxed contexts. It then uses the system theme.
  - `?theme=light|dark` overrides the stored value, for the screenshot script and tests.
  - Nothing else is stored, and nothing is sent anywhere.
- **The Pages gap is stated plainly.** Because GitHub Pages can't send headers, basic's workers run without a policy there. The "how it works" page says so and links the hosting guide for real deployments, where the policy goes in headers.

### 9. Link previews and accessibility

- **Every page has** a `<title>`, a description, and Open Graph and Twitter card tags, with one static 1200×630 image per section (landing, how it works, examples), made from the chosen design and committed.
- **Accessibility: WCAG 2.2 AA.**
  - Semantic HTML: landmarks, headings in order, tables with headers.
  - Everything reachable by keyboard; `prefers-reduced-motion` respected.
  - **Checked automatically** by axe (`@axe-core/playwright`) in the smoke test, behind one helper of ours, `expectAccessible(page)`. It fails on serious and critical findings. Axe is a dev-only dependency, and the helper is the only place that knows about it.
  - **Colour contrast** of the tokens is checked by our own script (ADR 0003).
  - **The rest by hand:** keyboard order and screen-reader labels, from a short checklist in the site's README, run before a `site-v*` tag.

### 10. Copy rules

- **The positioning above.** Never "faster than native". The cost is stated plainly next to what Isoloop gives.
- **Performance is worded as measurements,** with the device, the build and the tag.
- **The maintainer reviews the copy** before a `site-v*` tag.

### 11. CI

One `site` job on PRs and pushes to main, when `apps/site`, `packages/ui`, `apps/basic` (the landing page embeds it) or any `example.json` changes:
- **The build,** including the `example.json` validation and the check that `library.lock` is on the library's `main`.
- **An internal link check:** our own script over the built site; external links aren't checked.
- **A Chromium smoke test** against the assembled site (every app, as deployed; the whole build takes about 20 s):
  - every page loads with no console errors, and a CSP violation counts as one
  - `expectAccessible` passes on every page
  - the basic iframe boots
  - crashing one of its isolates restarts it

### 12. The M4 docs

- **Docs render into this site's shell** (`packages/ui`) through an interface we own, with one dependency at most behind it and a conformance suite, so the dependency can be swapped.
- **The interface's shape is left to M4.** It will need more than source → HTML: front matter, a table of contents, code highlighting, API pages.
- **The engine is chosen by M4's ADR here,** together with how the guides and TSDoc are fetched from `isoloop/isoloop` at the release tag.

### Amended for the approved design (2026-11-14)

A second design round (concept A, "the recording") replaced the first layout, and the positioning broadened from dashboards to web apps in general. This changes decisions 2, 3, 4, 7 and 11. Where this section and the decisions above disagree, this section wins.

**Pages (decision 2):** adds `/features/`.

| Path | Page |
| --- | --- |
| `/` | Landing |
| `/features/` | What Isoloop gives, one section per feature |
| `/how-it-works/` | The core diagrams |
| `/examples/` | The hub |
| `/404.html` | Not found |

The nav reads Home, Features, How it works, Examples, GitHub.

**The landing page (decision 3),** in this order:
1. **Introduction:** the headline "Event-loop isolation for web apps", one sentence on what Isoloop does (each part of an app on its own worker or in a shared pool, a message bus that keeps its records, restarted when it fails; React, Preact or plain DOM), and two actions: "See the features" and "Examples".
2. **The recording:** a live timeline of basic running (decision 4 below), with Block C, Crash A and Block the main thread.
3. **What it's for:** five uses, one line each: live dashboards and data-heavy UIs; apps built from many teams' parts; third-party or less-trusted widgets; backend-less apps; heavy work next to a UI.
4. **Features:** one line per feature, each linking its section on `/features/`.
5. **What it gives:** the behaviour table.
6. **What it costs:** the device table (decision 7).
7. **Limits:** "What Isoloop can't hide".
8. **How it works:** a short pointer to the diagrams.
9. **Examples:** basic, plant, markets.
10. **Install:** `@isoloop/*@next`, labelled pre-0.1.
11. **Footer.**

The principle "Code that shares data shouldn't share an event loop" opens `/features/` instead of the landing page.

**`/features/`:** nine sections, in this order: containment; restart and catch-up; the message bus; retention and replay; durable history; placement; your framework; safety; what it costs.
- **Live demos, three only:** containment, the bus, replay. Each starts when scrolled into view and pauses out of view, and with `prefers-reduced-motion` it updates without animating.
- **The rest are static figures or code.** The code samples are compiled and type-checked in CI, so they can't drift from the API.

**What runs live (decision 4):** the landing recording and the three feature demos draw **basic's real activity**, not a simulation.
- **Basic runs in an iframe** kept rendered but out of view. Not `display: none`, which stops its frames. Its own panes stay visible at `/examples/basic/`, and the demos link there.
- **Basic reports what really happens,** using only Isoloop's public API:
  - each isolate publishes a small record to a memory topic, `activity.v1`, as it works, so a blocked isolate shows as a real gap
  - the bus track shows the records actually published, including a publish the schema rejects
  - "stuck" and restarts come from the kernel's `isolate:state` and `isolate:crash` events
  - the main-thread track measures frame gaps
- **Basic posts these to the parent page with `postMessage`.** The parent sends back the controls (block, crash, block the main thread). Both sides check `event.origin` against their own origin and `event.source` against the expected window. A message in any other shape is ignored. The format is basic's, versioned (`isoloop-demo@1`), and documented in its README.
- **A same-origin iframe shares the page's main thread.** So "Block the main thread" really freezes the recording too, and the gap appears in it afterwards. The text says so.
- **Replay shows what basic does:** D subscribes from `earliest` and re-reads the retained notes after a restart. The text explains the three start positions (`latest`, `earliest`, `committed`) as the library implements them: after an isolate restarts, each subscription starts where its `from` says, and only `committed` reads on after its last commit.
- **The site still imports no `@isoloop/*` package.** It draws what basic reports.

**Measurements (decision 7):** the markets figures are left out until M3f (markets parity) measures markets against native with workers and pooled placements, as the plant was. Until then the markets card says so.

**CI (decision 11):** the smoke test also covers `/features/`, and checks that the recording receives basic's activity: a track draws, Block C produces a stuck span for C and D and then a restart, and a message from another origin or in another shape is ignored.

### Amended: the landing page refined (2026-11-18)

The maintainer's review of the live landing page: it didn't say what Isoloop is, it tied Isoloop to the browser and to three render options, its uses mixed in figures, its tables were sentences rather than comparisons, and its "how it works" said little. This changes decisions 3 and 7, and the 2026-11-14 amendment's landing order. Where this section and those disagree, this section wins.

**The landing page (decision 3),** in this order:
1. **Introduction:** the headline "Event-loop isolation for JavaScript apps", and one sentence on what Isoloop is: an open-source TypeScript library that lets you run the parts of an app in isolated workers, connected by a message bus and kept running by a supervisor; framework-agnostic, with React and Preact adapters. No platform in the headline or the sentence. Actions unchanged.
2. **The recording:** unchanged.
3. **What it's for:** six patterns, each with a short example and no figures, from the core promise to the narrowest need. Figures belong to the examples.
4. **Features:** unchanged.
5. **What it gives:** behaviour only, in short cells; the figures moved to the next table. It shows the opt-in `split` placement next to the default, because only there does a block visibly stall fewer widgets.
6. **What it costs, and where it helps:** decision 7 below.
7. **Limits:** unchanged.
8. **How it works:** a short explanation (host, workers and pools, the bus, the supervisor and what a restart reads back) and a link to `/how-it-works/`. No diagram on the landing page: framed at that width it reads poorly.
9. **Install:** with one line saying Isoloop runs in the browser. Nothing about later platforms until there is a public roadmap.
10. **Footer.**

The Examples section is gone: the nav and the introduction link to `/examples/`.

**Measurements (decision 7):** the landing page's figures are the desktop run only, the one run that measured every figure for every build in the same interleaved rounds. Each native build sits next to the Isoloop placement shaped like it (native and `one`; native + workers and `matched`), as A, B and Δ, grouped into responsiveness, faults and start-up, and cost. Each Δ says in words whether it's better or worse, without colour, so a cost reads as a measurement, not an alarm. Wide screens get one table; narrow screens one table per pair. Under it: how Δ is computed, what the native baseline lacks (a store written for the app, no bus; no containment, restart, replay, grants, schemas or acknowledged history); the phone results stay on the results pages, not on the landing page.

**Later the same day, the demo area:**
- **The demo's code** folds out of the recording's panel ("Show the code behind this demo", closed by default, a native `<details>`), as tabs: `main.ts`, `counter.ts`, `topics.ts`. It's basic's setup without its recording code, kept as type-checked files in `apps/samples/src/demo/`. Not a section of its own: open, it would make the page much longer.
- **Code is highlighted at build time** by the site's own tokenizer (`src/pages/code.tsx`): spans with token classes, coloured from the palette's hue steps, so no highlighter ships and nothing runs in the browser. Every code block on the site uses it.
- **The recording's status** is a labelled row of its own under the controls, so a change of text reads as a status, not as text jumping next to the buttons.
- **The caption above the recording** is three sentences.
- **Install stays last,** so a reader reaches it only after the rest of the page.

### Amended: "how it works" as a walkthrough (2026-11-18)

The maintainer's review: `/how-it-works/` was seven diagrams with a paragraph each, and explained little on its own. This changes the pages table's `/how-it-works/` row and decision 6's "the page" points; the diagrams themselves, their pin and their policy rewrite are unchanged.

- **The page is a walkthrough** of the runtime, one section per part: the host and its isolates; workers and pools; topics, records and the bus; rendering from a worker; the supervisor; restarts and catch-up; persistence and bus crashes; grants and safety; then the hosting policy (the Pages gap, as before) and where to go next.
- **One step at a time.** A row of step tabs (short names: Overview, Host, Pools, Bus, Rendering, Supervisor, Restarts, Persistence, Safety) sits under the introduction and stays below the header while scrolling. Each tab is a link to the step's `#id`, so links, the back button and reloads keep the step; Previous and Next close each step. Without JS every step shows in order and the tabs are a list of contents. The hosting policy and where to go next stay below the steps, always shown.
- **The diagrams sit in the step they explain, at the page's full width** and nearly a screen tall (`min(85svh, 60rem)`), not in the prose column. The runtime topology is the overview's. Every core diagram is still copied and shown; the pin moves to the end of the page. Rendering from a worker had none until isoloop#263 added `rendering`, the eighth (2026-11-19); its step shows it.
- **On the page, a diagram is the drawing alone** (`?embed=1`: none of the viewer's controls, title or cards), its frame sized to the drawing's proportions (its SVG's `viewBox`, read at build time) so all of it shows, at most `min(85svh, 60rem)` tall. **"Open full size" opens the viewer's presentation stage** (`?present=1`), with every control: theme, style, motion, export, route, lens, zoom.
- **Each diagram is described in words** under it: what its regions or columns are, then its arrows in order, from the diagram's JSON at the pin (the parts the library's drift test checks). A reader who can't make out the drawing still gets all of it.
- **Short code samples,** type-checked in `apps/samples` (`src/how/` for the new ones, reusing the features page's where they fit), highlighted like every other code block.
- **The numbers are the library's defaults at the pin,** each cited in `copy.ts`: heartbeats, restart limits and backoff, credit and the commit interval, the frame budget.
- **Safety reuses the features page's three facts,** so the two pages can't say different things.

### Amended: the examples hub as tabs (2026-11-18)

The maintainer's review of `/examples/`: a narrow column of long result paragraphs, small screenshots, and nothing on what to try. This changes decision 5's hub; the page is otherwise as the earlier amendments set it.

- **One example per tab,** with the same step tabs as "how it works" (`src/pages/steps.tsx`, `src/demos/steps.ts`, shared): `#basic`, `#plant`, `#markets`, `#processor`. No overview tab. Without JS every example shows in order.
- **Each tab:** its links, what it is, its screenshot at the page's width (one per theme where the app has both, shown by `data-theme`), what it shows (features, each linked to where the site explains it), what to try, and its measurements.
- **Measurements are data in each app's `example.json`** (`measurements`), so the app's own PR keeps them true: measured blocks (findings first, then an A/B/Δ table, a caption with device, browser, rounds and tag, the other engine in words, a link to the run), a block of findings alone for runs recorded by hand in one round (the phones), a run in progress with the previous one linked (the processor), or none, with why (Basic). Δ is copied as written, since it's the median of per-round gaps. The hub's build validates every field.
- **One source for the plant's desktop figures:** the landing page's and the features page's costs table read plant's `desktop` block, so the three pages can't disagree.

### Amended: the examples hub with live examples (2026-11-21)

The maintainer's review of the whole site before 0.1, on a local prototype. This changes decision 4 (what runs live) and decision 5's hub, and the tabs amendment above. Where this section and those disagree, this section wins.

**One panel per example page.** The rail ([ADR 0005](0005-page-navigation-and-status-marks.md), amended 2026-11-21) groups the examples by app: Basic; Dashboards, with Plant and Markets; Processor, with its Playground and its File processor. Each page has a panel of its own, `#basic` to `#processor-files`, and the pager steps through all five. A panel per app put both processor pages and all their text in one panel. The Processor's text and links show on both of its panels; what it shows and what to try go on Playground, and its measurements on File processor, since they measure the File processor.

**Basic and the Processor run on the page (decision 4).** Decision 4 said only basic runs on the site, below the landing page's hero. Now the hub also runs basic and both processor pages, each in a same-origin frame of the app with `?embed=1&start=manual`, loaded lazily. The dashboards keep their screenshots: they're full-page and heavy, so running them for every visitor would contradict the cost table, as before.
- **The idle app, under a Start.** With `start=manual` the app draws its real UI from its initial state, with no kernel and no worker: basic its pane frames and controls, the processor pages their controls, tiles and tables. The site draws a dimmed layer with a Start button over it. Start tells the frame to start by a same-origin message, with the origin and the source checked, and the app creates its kernel then. No worker runs before Start, checked through the browser's worker targets in review.
- **Leaving a panel resets its frame:** it reloads idle under the Start, so nothing runs unseen.
- **The working app only:** embedded, an app drops its header, its tabs, its intro and its page column, and fills the frame edge to edge on a transparent background. The hub's panel holds the text.
- **The full pages stay:** "Open full page →" sits on the frame's top edge and opens the app's own page, which has more room. The dashboards keep "Open live".

**One intro per page (decision 5).** Each live page's intro is written once, in its app's `example.json` (`embeds[].intro`). The app draws it on its own page, basic into its static HTML at build time, and the hub shows the same text, so the two can't drift. A test in the processor checks the thresholds its intro states against the page's own constants.

**Devtools on the examples.** Every page that runs Isoloop has the Devtools switch ([ADR 0003](0003-design-system.md), amended 2026-11-21): the dashboards' Isoloop builds and their interactive pages on their bar, the processor pages in their controls. On the hub, the same switch sits over the processor frames: it reloads the frame idle with `?devtools=1`, carries the flag to "Open full page", and makes the frame taller so the panel docks inside it. The panel starts with the app, on Start, and adds one worker.

**Alternatives considered.**
- **A screenshot as the poster, with "Run it here":** a picture of the app rather than the app, which the maintainer rejected; the idle UI shows what Start will run.
- **A Start button inside each app:** two Starts in one place once the hub had its own, and on the File processor the app's own Start (the generator) read as a second one. One click on the hub now starts both.
- **The hub panel as the only page for basic and the processor,** with their own paths sending a visitor to the panel: tried and reverted. The panel is narrower than the app's own page, and the redirect needed exceptions for the frames, query strings, the smoke tests on the live URLs, the screenshots and the benchmarks.
- **Running the dashboards on the hub:** their weight, for every visitor, as decision 4 said.

**Consequences.**
- A visitor tries basic and the processor without leaving the hub, and nothing runs until they ask.
- The apps gained a manual start and an idle view; without `start=manual` they start as before, so their benchmarks and tests are unchanged.
- (Bad) A started example stops when its panel is left, so a reader comparing two panels starts each again.

### Amended: the security policy on Pages (2026-11-21)

The site review before 0.1 found that decision 8 described the site's own pages, not the examples, and that the gap it stated was wider than it said. This changes decision 8's first and last points. Where this section and decision 8 disagree, this section wins.

- **The site's own pages carry the policy as a meta tag,** `default-src 'self'`, as decision 8 says: the landing page, features, how it works, the examples hub, the docs, the changelog and the 404.
- **The example apps carry none on Pages.** Basic, the Processor and the dashboards have no meta tag, and Pages can't send headers, so on this host their pages and their workers run without a policy. This was never decided; the apps simply never had the meta tag.
- **They run under the policy as a header everywhere else.** `isoloop()` from `@isoloop/vite` sends it on every response from `vite preview`, native and Isoloop builds alike, and from the Isoloop builds' dev servers (the native builds' `dev:native*` servers send none). So the E2E tests and the comparison runs, served by `vite preview`, run both sides under the same policy. That policy allows inline styles, since Isoloop's surfaces set style attributes (isoloop/isoloop#357).
- **The Examples page says so,** in place of How it works: one line under its introduction, linking the hosting guide (`/docs/hosting/`) for a real deployment, where the policy goes in headers. How it works no longer has the policy section.

### Amended: search metadata (2026-11-22)

This changes decisions 8 and 9. Where this section and those decisions disagree, this section wins.

- A page may carry JSON-LD in `<script type="application/ld+json">`: a data block, which doesn't execute. Inline scripts that execute stay banned.
- Each example has one indexable build per page, with a title, a description, a self-canonical and preview tags, and the sitemap lists that URL, never a redirect.
- Comparison builds, interactive modes and the 404 page carry `noindex`. Standalone diagrams carry `noindex, indexifembedded`. These pages need no description or preview tags.

### Amended: when the site job runs (2026-11-22)

The search test reads every deployed page, the other apps' included, but decision 11's paths didn't run it when those changed. This adds to decision 11's paths.

- **The `site` job also runs** when `shared/`, or the processor's or a dashboard's HTML, Vite config or index-page script, changes.
- **The `site` job also runs** when the editor shell's HTML or Vite config changes (`apps/editor/shell/`), since its three builds are assembled into the site.
- **Other changes to those apps don't run it,** so a PR to a widget doesn't wait for the site's build.

### Amended: benchmarks and alternatives (2026-11-24)

From the site plan for 0.1.1 (`docs/plans/0.1.1-site.md`, decisions 9–13, grilled Q1–Q26). This changes decisions 2, 3 and 7, and the 2026-11-18 landing order. Where this section and those disagree, this section wins.

**A new page (decision 2):** `/benchmarks/`, in the header's nav ([ADR 0005](0005-page-navigation-and-status-marks.md), amended 2026-11-24). In this order:
1. the latest results as charts, the full A | B | Δ tables folded under them;
2. the history across versions, shown once there are two runs of the same build (plant-bench); an older build’s run stays under the raw results;
3. the method: the machine, the rounds, the paired Δ;
4. the feature benchmarks;
5. links to the raw results.

**Where the figures come from (decision 7):**
- **plant-bench** (`apps/bench/plant/`), a frozen copy of the plant example, runs at every minor and major release on bench machine 1. Its results under `apps/bench/plant/results/<version>/` are what the site shows.
- **Each figure is labelled with what it was measured on:** the build, the `@isoloop/*` version, the date and the machine. Until the first plant-bench run, the pages show the current plant figures, labelled "plant at `@isoloop/*@0.0.0-next.b8ffdcf`, 2026-11-13, 4 cores fixed at 2.0 GHz".
- **Charts are our own static SVG**, from a component in `packages/ui` rendered at build time from the results JSON ([ADR 0003](0003-design-system.md)). No chart library and no script in the page, so `default-src 'self'` holds. Paired bars: grey for the baseline, one colour for better and one for worse, and the sign also in words, so colour is never the only signal.
- Decision 7's rules stay: figures are copied, labelled and linked, a labelled copy never changes, and every row stays, in both directions.

**The landing page (decision 3, as amended 2026-11-18):**
1. Introduction, the recording, what it's for: unchanged.
2. **How it works,** moved up from near the end (the maintainer's review of the local preview): the short explanation and its link, right after what it's for and before the features, so a reader sees how it runs before the list of what it does.
3. Features: unchanged.
4. **What it gives:** unchanged, with its Isoloop column labelled `matched`.
5. **What it costs, and where it helps:** four small charts in place of the table, each `matched` against native with workers: main-thread busy and typing median, then all-thread CPU and memory after GC. Then a link to `/benchmarks/`. The note on what the native baseline lacks stays.
6. **Limits:** unchanged.
7. **Alternatives, new:** a short table of Isoloop and the six alternatives with 3–4 columns of marks, from the same data as `/features/#compared`, then a link there.
8. Install (now listing `zod` with the packages, since the sample uses it), footer: unchanged.

**Alternatives considered.**
- **Keeping the costs table on the landing page:** its rows of A, B and Δ for two pairs are easy to skim past. Four charts show the two gains and the two costs at a glance; the tables stay one click away.
- **Benchmarking the alternatives:** they do different jobs, and a figure taken on our own setup of someone else's project invites the wrong reading. The comparison stays to what each one does, from its own docs.
- **A chart library:** it would ship script to the page and break `default-src 'self'` or add a build dependency we'd have to wrap; the bars are simple enough to draw ourselves.

**Consequences.**
- The figures live in one place and are measured the same way each release, so a change between versions shows.
- (Bad) The site's figures wait on a manual server run each minor release.
- (Bad) The landing page gains a section.

### Amended: plain JavaScript work on `/benchmarks/` (2026-11-24)

From the js-bench plan (`docs/plans/js-bench.md`, grilled Q1–Q22). This changes decisions 2 and 7, as amended earlier today. Where this section and those disagree, this section wins.

**A second benchmark on `/benchmarks/` (decision 2):** a section of its own, **Plain JavaScript work**, after the plant sections and before the raw results, with its own entry in the page's navigation. It holds:
1. what it was measured on: the bench, the `@isoloop/*` version, the date, the browser and the machine;
2. what we found, in plain English, in operations per second;
3. one paired-bar chart per tier at four copies, with plain Workers as the grey baseline and Isoloop (a worker each) as the bar;
4. a table for one copy: the main thread, a plain Worker, Isoloop;
5. how late the page's own timer fires, per placement;
6. any open cost, stated plainly, with a link to its issue;
7. the method in short, with all five placements and the balancer scenario folded under it as tables.

The plant sections don't change. "Raw results" lists both benchmarks.

**Where its figures come from (decision 7):**
- **js-bench** (`apps/bench/js/`) measures plain JavaScript work, such as sorts, Maps, Sets, JSON and `structuredClone`, on the main thread, in plain Workers and in three Isoloop placements. Its results under `apps/bench/js/results/<version>/` are what the section shows.
- **It runs before every minor and major release,** never for a patch (amended 2026-11-24), as the release's comparison with the one before. The page updates at the same releases, together with plant-bench, so the page's two benchmarks always come from the same version.
- **The machine has a name: "bench machine 1"** (`bench-machine-1` in data), described in `apps/bench/machines.md`. A new machine gets the next number, and its first run is the previous release again, as its own baseline. No hostname goes into the repo.
- Decision 7's rules stay: figures are copied, labelled and linked, a labelled copy never changes, and every row stays, in both directions. A Chromium-only run says so in its label.

**Alternatives considered.**
- **A page of its own** (`/benchmarks/js/`): it would split the measurements across two pages and add navigation. One page holds both until there are enough benchmarks for tabs.
- **Keeping the bench private and publishing only its figures:** it breaks decision 7, since nothing could be linked.

**Consequences.**
- A reader sees what Isoloop costs for plain work as well as for a dashboard, in the same units each release.
- (Bad) One more manual server run before each release, about nine hours.
- (Bad) `/benchmarks/` gets longer.

### Amended: an app's diagrams (2026-12-24)

This adds to decision 6, which stays as it is for the library's diagrams.

- **An app's diagrams can go through the site's diagram build,** as the library's do, and carry the same policy tag. The large-file editor's are the first. They come from this repo and are checked by the app's own drift test, so the library pin doesn't apply to them.
- **The plant's diagrams stay as they are:** copied, with no policy.

### Amended: exporting a diagram (2026-12-24)

This changes decision 8's first point for the diagram pages the site builds. Where this section and decision 8 disagree, this section wins.

- **The diagram pages the site builds carry `default-src 'self'; img-src 'self' blob:`.** The viewer makes an exported picture from a `blob:` image it creates in the page; loading it sends no request. No other page's policy changes.

### Amended: figures measured on an untagged build (2026-12-25)

This changes decisions 5 and 7, with [ADR 0001](0001-what-this-repo-is.md)'s amendment of the same date.

- **A block in `example.json` names a release tag, or the commits it was measured at** (decision 5): the isoloop/web commit, and the isoloop/isoloop commit when the run built the library itself. One or the other, never both. The schema refuses a block with neither.
- **`/benchmarks/` prints what the block names** (decision 7): "measured at `plant-v0.4.4`", or "measured at isoloop/web `114a7bc` with isoloop/isoloop `6d82659`".
- **The results behind a commit don't change either,** so decision 7's rule holds: newer measurements mean a new tag or new commits, and a new label.

### Amended: the editor's diagrams page (2026-12-27)

This adds to the pages table and to decision 11's paths.

- **`/examples/editor/architecture/` is a page of the site.** It lists the large-file editor's four diagrams, which the site's diagram build puts beside it, and links the editor and its tab.
- **The `site` job also runs** when the editor's diagrams change (`apps/editor/architecture/`), since the site builds them.

## Consequences

**Good**

- (Amendment) The demos show Isoloop actually running, with nothing simulated. A regression in containment or restart shows up on the front page and in its smoke test.
- No framework or template engine to learn, update or replace. The only build tool is Vite, which the repo already uses, plus our own short plugins.
- The site follows the hosting guide's policy itself, and the smoke test fails on any violation.
- The live demo is the real basic example, so there's one demo to keep working, and its E2E covers it.
- Nothing on the site loads from another origin, so there's nothing to track the visitor and nothing that breaks when a third party changes.
- A new example appears on the hub from its own PR, with no edit to the site.
- The figures say exactly what they are: which device, which build, which tag.

**Bad**

- (Amendment) The demos depend on basic's message format, so a change to basic can break the landing page. The format is versioned, and the smoke test covers both sides.
- (Amendment) A hidden iframe running basic costs the landing page basic's workers: three plus the bus, on every visit.
- Our own plugins for partials, the hub and the diagrams are code we maintain, where a static-site framework would ship them.
- No syntax highlighting until the M4 docs engine. Code on these pages is plain `<pre>`.
- The live demo only shows what basic does. The plant's scale is a click away, not on the page.
- The diagrams come from another repo at a pinned sha, so a redrawn diagram reaches the site only when someone bumps the pin.
- Screenshots go stale unless someone runs `pnpm screenshots`.
- (Amendment) On Pages the examples run without the policy, pages and workers alike. The Examples page says so, but the live examples aren't under the policy the hosting guide recommends.
- Axe is a dependency in the smoke test, kept behind `expectAccessible`.

## Alternatives considered

- **VitePress, Starlight or Astro:** good static-site and docs engines, but each brings a framework (Vue, Astro's compiler) and its own theme, for pages that are mostly HTML. The docs engine is M4's choice, behind decision 12's interface.
- **Preact or React islands:** the site has nothing stateful outside basic, which runs in its own iframe.
- **Hand-written HTML with no build:** simplest, but no `base` handling, no partials, no hashed assets, and no hub built from `example.json`.
- **A template library (Nunjucks, Handlebars, Eta):** a dependency for two includes and one generated page.
- **Validating `example.json` by hand, or with a JSON Schema validator:** a hand-written check means writing our own error messages. A JSON Schema validator is a new dependency, though editors would autocomplete the file. `zod` is already in the catalog and can export a JSON Schema if that's wanted later.
- **Static SVG or PNG exports of the diagrams, inline:** lighter, but a second file per diagram to render, commit and keep current, in both themes. **Links only:** cheapest, but the page would show no diagrams.
- **The theme in a cookie:** cookies are for a server, and Pages ignores them. Each one goes with every request, and the Cookie Store API's change events aren't in Safari 16.4 or Firefox 114, so frames couldn't follow a change. **The theme as `?theme=` on each iframe:** it works, but every switch reloads the iframes, and basic restarts its isolates.
- **No automated accessibility check:** hand checks only. Axe catches the mechanical failures (missing labels, contrast, landmarks) on every PR, for one dev dependency.
- **Fixing the docs interface now (`renderMarkdown(source): html`):** M4 needs more than that, so the signature would be rewritten then.
- **A live demo written for the site:** the first plan. It duplicated basic and made the site depend on `@isoloop/*`. Embedding basic removed both.
- **Embedding plant and markets live,** on the landing page or behind a click on the hub: cramped in a section, and a heavy load for every visitor. Cards with "Open live" instead.
- **Fetching measurements from the dashboards' result files at build time:** one source of truth, but for four rows whose source can't change after its tag.
- **Analytics** (Plausible, GoatCounter, GA): a third-party script against `default-src 'self'`. GitHub's repo traffic and npm downloads cover what we'd learn before 0.1. Revisit at the launch.
- **Screenshots taken in CI:** live data makes every run's images differ, so they'd change in every PR.
- **(Amendment) Simulated demos,** as in the design prototype: easy to control and to slow down, but they would show a drawing of Isoloop, not Isoloop. With a real library behind the page, the front page would sell a sketch.
- **(Amendment) A telemetry API in the library for the site:** the kernel's events and the bus already carry what the demos need, so the site needs nothing the library doesn't already offer every app.
- **(Amendment) Showing basic's own panes next to the recording:** two views of the same four isolates compete for attention. The recording is the demo, and the panes are one click away.
