# Editor remote

The large-file editor's editor remote (M9, [plan](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-large-file-editor.md)). It's built with Vite and `@module-federation/vite` (`pnpm build`) and exposes `./Editor`, which renders on the main thread, and `./Editor.isolate`, the same component through the Preact adapter (task A1), shared Preact as singletons. It also holds the query box's parser and compiler (task A4) and the input viewer (task A5a); the output viewer and the panels come with A5b. The component shows whether the engine is up, from `parse.progress`, a message when the engine stopped because another tab holds the file (`blocked: 'open_elsewhere'`), and the input viewer. The shell that loads it is [`../shell`](../shell/).

## The query box

[`src/query/`](src/query/) compiles the pipe syntax to the engine's `QueryPlan` (shared with [`apps/editor/engine`](../engine/)):

```
level=error http.status=500 | count by service, region
level=error | fields ts, msg
```

`compileQuery(text)` returns `{ ok: true, plan }` or `{ ok: false, error: { start, end, message } }`, with offsets the UI can underline. Only plans that pass `checkPlan` come out, and nothing is evaluated. The grammar and the rules it adds to the plan's are in the TSDoc of `parse.ts` and `compile.ts`.

## The input viewer

[`src/viewer/`](src/viewer/) shows the file's lines in a virtualised list: it renders only the rows in view, plus 20 above and below, and asks the engine for their lines with `request` on `results.page` as you scroll (decision 11).

- **It measures nothing.** In an isolate the editor can't read sizes from the page, only `scrollTop` as the last `scroll` event brought it, so rows are 20 px high, never wrap, and the viewport shows 30 of them ([`geometry.ts`](src/viewer/geometry.ts)). The viewer never moves the scroll offset itself.
- **Pages come in blocks of 200 lines** ([`pages.ts`](src/viewer/pages.ts)), two requests at a time, nearest the top of the view first. The 64 blocks nearest the view are kept and the rest dropped. A reply with fewer lines than asked is asked for again: at once when the engine cut the page at its character cap, after 250 ms when the lines aren't parsed yet. A request that gets no reply in 5 s fails. A failed request is tried again after 250 ms, then twice as long each time, up to 8 s, and after 250 ms again once a reply comes. Each block keeps its own wait, so a long back-off doesn't hold up a block that waits less. At most two requests are out at once, including ones from before the pages were dropped for another file. After a failure the viewer's head says "The engine isn't answering; lines will show when it does." until one does.
- **The scroll range follows bytes** (decision 86, [`lines.ts`](src/viewer/lines.ts)). Each `parse.progress` carries the open file's `id` and its `size` in bytes, and is an exact pair of bytes and lines. The range's height is set once per file, from the first record past byte 0: the lines the file would have at that rate, 20 px each, at most 8 million pixels (under Firefox's cap on an element's height). It never changes after that. A scroll offset is a place in the file's bytes, and the pairs the records leave turn it into a line, linearly between them, so an offset shows the same line however far the parse has got: a view left alone stays on its line, and Home, End and the wheel go where they should during a parse. Past the lines parsed so far the rows are empty, with no number, and no page is asked for. Once the file is parsed, the range's end shows its last screen, with the last line a row up from the bottom, above the horizontal scrollbar. That scrollbar is always there, and the rows are as wide as the widest line seen in the file, so rows waiting for their text don't change either scrollbar or move a view scrolled right. The cost: the scrollbar follows bytes, so where lines are much longer, the same scroll distance passes fewer of them.
- **During a parse** the engine answers between its 10 ms parse slices (decision 26), so a scroll never waits for the parse to finish. While the id stays the same, as when the engine restarts and resumes, the viewer keeps its pages and never shortens the list. A new id drops the pages and starts a new viewport at the file's top (decision 87), an empty file's included. The record an engine publishes when it starts has no id and changes nothing.
- **Styles** are one stylesheet ([`viewer-css.ts`](src/viewer/viewer-css.ts)), added with `ctx.styles` in an isolate and adopted into the document on the main thread, since the CSP has no `'unsafe-inline'`. Rows are placed through the element's `style` object, which the CSP doesn't govern.
- **What it asked for** is on the viewer's element, with the open file's id as `data-file` and the line at the top as `data-top-line`: `data-page-replies`, `data-page-failed`, `data-page-max-count` (the most lines one request asked for) and `data-page-max-bytes` (the largest reply as the bus counts it, which refuses one over 256 KiB). The E2E reads them.

Each entry passes the editor the hooks it reads the bus with: `useWatch` and `useRequest` from `@isoloop/preact` in an isolate, the shell's kernel on the main thread.
