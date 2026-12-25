# The comparison of the three builds

Measures the editor's three builds side by side: **Native** (everything on the main thread but the output's writer worker), **Native + worker** (the engine in a worker of the page's own) and **Isoloop** (the editor and the engine as isolates). `run.ts` runs it and writes a summary. Figures for the write-up come from [bench machine 1](../../../bench/machines.md) only; a run anywhere else shows that the runner works.

```sh
pnpm --filter editor compare --passes undisturbed --sizes 10 --rounds 1   # a quick look
apps/editor/shell/comparison/bench-run.sh measured --sizes typing=200 …   # bench machine 1
```

The options are at the top of [run.ts](run.ts). The passes that act during a parse have no default sizes: the parse has to last long enough for their samples.

## The passes

| Pass | Builds | What the page does | Figures |
| --- | --- | --- | --- |
| `undisturbed` | all three | parses the file | parse time, first progress, first output row; CPU and memory (Chromium) |
| `typing` | all three | types in the query box during the parse | key to changed text, key to the page's next frame |
| `scroll` | all three | scrolls the input viewer, and jumps to pages it hasn't read | late frames as a share, page reads |
| `crash` | Isoloop, Native + worker | crashes the engine once, at a set share of the file | restart time, bytes parsed again |
| `readers` | Isoloop | parses with `?read=watch`, then with `?read=topic` | values the editor was handed, messages posted, by type |
| `files` | Isoloop | keeps the open file, then generates one of the same size | time of each |

Native isn't in `crash`, since nothing restarts an engine on the main thread, and neither native build is in `files`, since "Keep for later" and "Generate logs" need the kernel.

## How it measures

- **The same for all builds:** the file's bytes (the generator's seeded logs), the file input, the server ([serve.ts](../scripts/serve.ts), with its policy header, recorded in `run.json`), production builds, and one probe script ([probe.ts](probe.ts)).
- **One page at a time,** each in a browser and a fresh persistent profile of its own, on a disk. Each round runs the builds in another order, and reads the file once first, so every build opens it from the disk cache.
- **Nothing outside the page polls it during a parse.** The probe watches the page's own `data-` attributes and hands its readings over once, at the end.
- **The parse clock** starts at the file input's `change` event, so it includes handing the file to the engine. It ends when the page shows the whole file parsed, which the engine sends at once. The engine's first pass over the file is the parse, so it has no figure of its own. In the Isoloop build the `File` crosses the bus; in the native builds it's a function call or a `postMessage`. "First progress" is the figure that includes that step.
- **The query is the page's default:** none, so the output is every line. The typed text isn't a valid query at any length, so typing publishes no plan. Each key changes the error line, which repeats the text, and the figure is the time to the first frame after that change.
- **A key counts from when it was sent,** on the page's clock. Firefox stamps a key event only when the main thread gets to it, so the event's own time would leave out the wait. Keys go out by the clock, whether or not the page keeps up, at a slightly uneven pace: at an even 100 ms every key would land at the same point of a 60 Hz frame. Firefox draws a frame right after a key, where Chromium waits for the next one, so key figures are compared within a browser, not between the two.
- **A page read** is a jump to a part of the file the viewer hasn't read, from when the jump was due to when every row has its text. **Late frames** are the page's own frames: in the Isoloop build a frame can be on time while the viewer's rows are still on their way, and the page-read figure covers that part.
- **CPU** is seconds per parse: the main thread, all the page's threads, and beside them the browser's own process, which does the file storage work. **Peak memory** is the highest of four samples a second (PSS), with the kernel's own peak (RSS) beside it. Both are Chromium on Linux only.
- **Runs left out:** a round's builds run again when one of them had something happen to it that the pass didn't do: a plan published, a restart, a worker started, topics kept in memory only, an error. The summary lists them. A page that stops is a result, not a run left out.

`loaded.json` lists the scripts each build's page loads, with their sizes, and the bytes in the remotes' files that come with the topic definitions, which the native pages load and never use: the `@isoloop/*` code, and Zod, which the topics' schemas are written with.
