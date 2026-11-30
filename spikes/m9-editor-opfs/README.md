# M9 spike 2: large files, OPFS and page reads in Isoloop workers

Throwaway code for the second spike in isoloop/isoloop `docs/plans/m9-large-file-editor.md` (decision 22). It's never merged; the write-up is `docs/plans/m9-spike-2.md` in isoloop/isoloop.

- `src/contracts.ts`: `file.opened.v1` (a `File` handle and/or an OPFS path), a persistent twin for the codec check, `spike.cmd.v1` (commands with one reply), `results.page.v1` (requestable pages) and `parse.progress.v1`.
- `src/engine.ts`: a headless isolate. Reads an OPFS file with a sync access handle in chunks, reads a `File` handed over the bus with `slice().arrayBuffer()`, copies that `File` into OPFS, parses NDJSON in slices that yield, and answers page requests from a line index while it parses.
- `src/generator.ts`: a headless isolate that writes seeded NDJSON straight to OPFS with a sync access handle.
- `src/main.ts`: the host. Writes the chosen file to OPFS with `createWritable` (`write` and `pipeTo`), publishes it on the bus, and measures page-read latency and main-thread lateness during a parse.
- `gen.mjs`: the same NDJSON on disk, for the file input (`data/log-60.ndjson`, `data/log-200.ndjson`).
- `probe.mjs`: every check on Chromium, Firefox and WebKit, in persistent contexts (WebKit's ephemeral ones have no OPFS: `opfs-check.mjs`).

The editor's files live under OPFS `editor/`, apart from the bus's `isoloop/topics/`.

```sh
pnpm install --ignore-workspace
pnpm build && node gen.mjs 60,200
npx vite preview &            # port 5190, with the CSP from @isoloop/vite
ROUNDS=3 node probe.mjs > results.json
node opfs-check.mjs           # OPFS in ephemeral and persistent contexts
```
