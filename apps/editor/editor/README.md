# Editor remote

The large-file editor's editor remote (M9, [plan](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-large-file-editor.md)). It's built with Vite, `@module-federation/vite` and `isoloop()` from `@isoloop/vite` (`pnpm build`) and exposes `./Editor`, which renders on the main thread, and `./Editor.isolate`, the same component through the Preact adapter (task A1), shared Preact as singletons. It also holds the query box's parser and compiler (task A4); the viewers come with the other tasks. For now the component shows whether the engine is up, from `parse.progress`, and a message when the engine stopped, for each `blocked` code: another tab holds the file (`open_elsewhere`), storage is full (`no_space`), or another error (`failed`). The shell that loads it is [`../shell`](../shell/).

## The query box

[`src/query/`](src/query/) compiles the pipe syntax to the engine's `QueryPlan` (shared with [`apps/editor/engine`](../engine/)):

```
level=error http.status=500 | count by service, region
level=error | fields ts, msg
```

`compileQuery(text)` returns `{ ok: true, plan }` or `{ ok: false, error: { start, end, message } }`, with offsets the UI can underline. Only plans that pass `checkPlan` come out, and nothing is evaluated. The grammar and the rules it adds to the plan's are in the TSDoc of `parse.ts` and `compile.ts`.
