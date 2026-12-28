# Isoloop web

The [Isoloop](https://github.com/isoloop/isoloop) website, its examples and its design system, served at **[isoloop.dev](https://isoloop.dev/)**. Everything here is built on the published `@isoloop/*` packages, installed from npm the way any app would; the library itself, its guides and its ADRs live in [`isoloop/isoloop`](https://github.com/isoloop/isoloop).

- **Decisions** about this repo are in [`docs/adr`](docs/adr): what the repo is (0001), how the site is built (0002), the design system (0003), publishing and governance (0004).
- **Plans** are in [`docs/plans`](docs/plans), starting with the [website plan](docs/plans/site.md).
- **Apps** are packages under `apps/`, grouped by kind (`apps/dashboards/<name>`, and `apps/bench/<name>` for the frozen benchmark builds). The live examples are at [isoloop.dev/examples](https://isoloop.dev/examples/).
- **Shared packages** are under `packages/`: [`ui`](packages/ui), the design system, and [`compare`](packages/compare), the head-to-head comparison runner the dashboards share. Both are private.

| App | What it shows |
| --- | --- |
| [`apps/site`](apps/site) | isoloop.dev itself: the landing page, `/features/` (one entry per feature, each with its proof links), how it works (the library's diagrams), the examples hub, built from each app's `example.json`, and `/changelog/`. Preact at build time only; no framework code reaches the browser. |
| [`apps/basic`](apps/basic) | The smallest example: four vanilla isolates on three event loops, A and B on their own workers, C and D sharing a pool. Block or crash any of them; a pool is a unit of failure. It's embedded on the landing page. [Live](https://isoloop.dev/examples/basic/) |
| [`apps/dashboards/markets`](apps/dashboards/markets) | A backend-less markets dashboard: public exchange feeds, cross-market aggregates and alerts, all in the visitor's tab. One code base, six builds (native and Isoloop, each with React and with Preact; native + workers with React; a mixed React and Preact Isoloop build), three Isoloop placements (`own`, `matched`, `one`), in Lite, Normal and Heavy sizes, with live metrics. An interactive page adds and edits widgets; the Isoloop builds expose two tools to agents, and `?devtools=1` adds the devtools panel. [Live](https://isoloop.dev/examples/dashboards/markets/) |
| [`apps/dashboards/plant`](apps/dashboards/plant) | A telemetry dashboard for a fictional plant of eight machines: 72 widgets on seeded high-rate sensor data. Three builds (native, native with a data worker per machine, Isoloop), and placements of the Isoloop build's isolates in workers and pools. An interactive page adds and edits widgets, and `?devtools=1` adds the devtools panel. [Live](https://isoloop.dev/examples/dashboards/plant/) |
| [`apps/bench/plant`](apps/bench/plant) | plant-bench: a frozen copy of the plant dashboard, pinned exactly, measured on bench machine 1 at every minor and major Isoloop release. Its results are the figures the site publishes. Never deployed. |
| [`apps/bench/js`](apps/bench/js) | js-bench: plain JavaScript work (no components, no DOM) on the main thread, in plain Workers and in Isoloop's placements, in operations per second. Run on bench machine 1 before every Isoloop release ([the machines](apps/bench/machines.md)). Never deployed. |
| [`apps/processor`](apps/processor) | Background work as headless isolates, placed by `@isoloop/balancer`. The Playground: add tasks, set each one's CPU, block or crash it, and watch the balancer move it between worker pools. The File processor: groups of processors share a seeded stream of synthetic files through the bus's consumer groups, measured on a worker each, in one pool and with the balancer ([results](apps/processor/comparison/README.md)). [Live](https://isoloop.dev/examples/processor/) |
| [`apps/editor`](apps/editor) | An editor for large NDJSON logs, from three separately built parts: a React shell, and a Preact editor and a headless parsing engine it loads with Module Federation. Query and scroll a file while it parses, and block or crash either part. Three builds of the same parts: native, native with the engine in a worker, and Isoloop ([measured](apps/editor/shell/comparison/results)). [Live on the preview site](https://next.isoloop.dev/examples/editor/) |

## Browser support

Safari 16.4 or later, or a recent Chrome, Edge or Firefox. That's Vite's default build target ("Baseline Widely Available": Chrome and Edge 111, Firefox 114, Safari 16.4), and what the Isoloop builds need: module workers, `OffscreenCanvas` drawn in workers, and adopted stylesheets on a shadow root. The native builds also call ES2023 array methods (`toSorted`, from Safari 16).

On anything older, each page says so instead of staying blank. Every app page carries a plain-HTML notice and a small classic script, `browser-check.js`, both from [`shared/browser-check.ts`](shared/browser-check.ts):
- the notice shows even when no script runs
- the script names what's missing and stops the app from starting (`shared/guard.ts`)
- the app removes the notice once it has loaded

The script is a file, not inline, so it runs under the hosting guide's `script-src 'self'` policy.

## Setup

Node 26 (`.nvmrc`) and pnpm 12 (`packageManager`), as in the main repository.

```bash
pnpm install
pnpm check            # format, lint, typecheck, unit tests
pnpm e2e              # Playwright, all three engines
pnpm --filter markets dev
pnpm --filter processor dev   # the Playground; the File processor at /files/
```

The apps use one version of every `@isoloop/*` package, set in `pnpm-workspace.yaml` (`catalogs.isoloop`). To move to a newer one, change it there and run `pnpm install`.

## Releases

Each app keeps a `CHANGELOG.md`, written by [Changesets](.changeset/README.md) ([ADR 0004](docs/adr/0004-publishing-and-governance.md)):

1. **Every change** to an app or a shared package adds a changeset (`pnpm changeset`), or carries the `no-changeset` label when it's internal-only. CI checks it.
2. **To release,** run `pnpm release:version` on a branch (not `pnpm version`, which is pnpm's own command). It bumps each app's version from the pending changesets and writes its changelog section. Merge that PR.
3. **Tag** the merge commit `<app>-v<version>`, with the version from the app's `package.json` (for example `plant-v0.2.1`; the editor's is `apps/editor/shell/package.json`). Tags can share that commit: GitHub Pages keeps the first deploy of a commit, so push `site-v*` first, then the app tags, one per push ([AGENTS.md](AGENTS.md#releases)).
4. **The release run** checks, deploys, and then creates a GitHub Release for the tag with the changelog section as its notes.

### Publishing queue

Every PR in `isoloop/isoloop` and here ends with a `Site impact:` line. Those merged with `update needed` are listed in one issue, **Publishing queue**, kept by a workflow (`.github/workflows/publishing-queue.yml`) every 6 hours, on pushes to `main` and by hand ([ADR 0004](docs/adr/0004-publishing-and-governance.md), decision 7). An item is ticked when its PR's description says `done in web#N`, or by hand; the `publish` skill takes each one to the site.

## The steward

The **Steward** check (`.github/workflows/steward.yml`) runs the site steward (`isoloop/web` `.claude/agents/steward.md`, [ADR 0004](https://github.com/isoloop/web/blob/main/docs/adr/0004-publishing-and-governance.md) decision 6) on every PR: it reviews the change against the code and the rules, posts one comment that it updates on each push, and fails on must-fix findings. The rules it applies come from the base branch, never from the PR. Drafts, Dependabot and PRs from forks are skipped. The maintainer can set the `steward-override` label to skip it. It needs one Actions secret, added in the repository under **Settings → Secrets and variables → Actions → New repository secret**: `ANTHROPIC_API_KEY` (an API key from the Anthropic Console) or `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`, using a Claude subscription). Until one is set, the check passes with a "steward not configured" notice.

## License

MIT
