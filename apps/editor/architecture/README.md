# Large-file editor diagrams

What runs on which thread in each build of the large-file editor, and how the Isoloop build starts (M9, decisions 18, 20 and 99 of the [plan](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-large-file-editor.md)). The site publishes them at `/examples/editor/architecture/`, through its own diagram build (`editorDiagrams` in [`apps/site/build/diagrams.ts`](../../site/build/diagrams.ts)).

| File | What it shows | Threads |
| --- | --- | --- |
| `isoloop` | The Isoloop build's default: the editor and the engine each in a pool of its own, the generator on its own worker while it writes, and the bus worker. Notes say what `?editor=main` and `?engine=main` move | 1 + 2 + bus, and 1 more while the generator writes |
| `native` | Everything on the main thread, and the writer worker the engine's output goes through | 1 + 1 |
| `native-workers` | The editor on the main thread, and the engine in a worker of the page's own | 1 + 1 |
| `start-up` | The Isoloop build from page load to the engine's first progress record, with notes on what `?engine=main` and `?editor=main` change | |

How a worker loads an `mf:` source is drawn once, in the library's [`mf-load`](https://github.com/isoloop/isoloop/blob/main/docs/diagrams/mf-load.json) diagram, and the start-up sequence doesn't repeat it.

Each diagram is an [Archify](https://github.com/tt-a1i/archify) candidate (`<name>.json`) and its rendered page (`<name>.html`). Both are committed, so building and deploying the site doesn't need Archify. The pages were rendered at `5756446`, and their cited sources link to the code there. The JSON's citations follow main (below), so their lines can differ from what a page links to until it's rendered again. Two texts in the JSON are newer than the pages as well: `isoloop`'s "How to read it" item on who reads `query`, and the note on the editor's subscriptions in `start-up`. Both say that the editor's isolate reads `query` back after a restart ([isoloop/web#539](https://github.com/isoloop/web/issues/539)), and the pages show them once they're rendered again.

Export needs the page to be served over http: in Chromium and WebKit, a page opened straight from disk exports a file without the diagram's colours.

## Keeping them true

[`../shell/src/architecture.test.ts`](../shell/src/architecture.test.ts) runs with the shell's unit tests (`pnpm test` in `apps/editor/shell`). It checks what the code can confirm:

- **Threads:** each build diagram's thread count, its pools, its own workers and its plain workers match `THREADS` in [`../shell/src/threads.ts`](../shell/src/threads.ts), the table the shell starts them from: the parts' pools, the generator isolate's id, and the native builds' worker names. The isolates on the cards add up to the pools and own workers. The devtools panel's worker and the layouts `?editor=main` and `?engine=main` give aren't counted.
- **Start-up:** the start-up's two spawns are in the shell's order (`PARTS`), with the ids, `mf:` srcs and pools `manifestOf` gives.
- **Sources:** citations follow main. Each one carries `anchor`, the text of its first cited line that occurs once in its file (`anchor_offset` lines into the range when that isn't its first line), and the test fails when that text isn't on its line.
  - **After moving or editing cited code,** run `node apps/editor/shell/scripts/anchors.ts --fix` from the repo root. It finds each citation again: a moved file by its name in the same part of the editor, then the anchor's one line in it.
  - **A citation it can't find needs a person:** the cited code changed, so the diagram may need redrawing.
- **Export's fonts:** each page has the `archify-fonts` element, and its script fills it with the fonts the page links. Without the element, Export gives no file; with it left empty, the file has no fonts inside.
- **Colours:** no shape is coloured by a `style` attribute, which `style-src 'self'` refuses.

It doesn't check layout, wording or arrows. When the code changes what a diagram shows, redraw it.

[`../shell/scripts/anchors.ts`](../shell/scripts/anchors.ts) and `externalize.mjs` are copies of the library's, in isoloop/isoloop `docs/diagrams`, with this app's paths. `externalize.mjs` also marks each page `noindex`.

## Re-rendering

Archify isn't part of this repo's toolchain. To re-render after editing a JSON:

1. Install the Archify skill or CLI, and set each changed diagram's `meta.repository.revision` to the main commit you render from, so its page links to the lines its citations name. Archify's schema has no `anchor` or `anchor_offset`, so render from a copy of the JSON without them.
2. From the repo root, for each changed diagram, run:

   ```bash
   node <archify>/bin/archify.mjs finalize <type> <copy>.json apps/editor/architecture/<name>.html \
     --repo-root . --quality showcase
   ```

   `<type>` is the JSON's `diagram_type`. If no Chrome is found, set `ARCHIFY_CHROME` to a Chromium executable, for example Playwright's.
3. Run `node apps/editor/architecture/externalize.mjs`. It moves each page's inline scripts and `<style>` blocks into the shared `viewer-<hash>.js` and `.css` files, marks each page `noindex`, and deletes viewer files no page uses any more. The JSON data blocks stay inline. The viewer's Export needs the fonts as text, so the script also adds an empty `archify-fonts` data block and a shared script that fills it. A shape's `style="fill: …"` becomes a `fill` attribute. After this step, a `script-src 'self'` policy refuses none of the pages' scripts. A `style-src 'self'` policy still refuses the `style="--step:N"` attributes Archify writes on nodes, arrows and arrow crossings, which time the entrance animation, and the inline styles the viewer's script adds, such as the `<style>` element for its flow animation. The diagrams still load and read correctly.
4. Delete the `*.delivery.json`, `*.finalize*.json` and `*.browser-check.json` files Archify writes next to each page. They aren't committed.
