# The comparison of the three builds

Measures the editor's three builds side by side: **Native** (everything on the main thread but the output's writer worker), **Native + worker** (the engine in a worker of the page's own) and **Isoloop** (the editor and the engine as isolates). `run.ts` runs it and writes a summary. Figures for the write-up come from [bench machine 1](../../../bench/machines.md) only; a run anywhere else shows that the runner works. **The results are in [`results/`](results/README.md).**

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
| `readers` | Isoloop, a build of its own | parses with `?read=watch`, then with `?read=topic` | records on the topic, values and messages each reader received, records missed, values the editor was handed |
| `files` | Isoloop | keeps the open file, then generates one of the same size (1, 10, 60 or 200 MiB, as the page offers) | time of each |

Native isn't in `crash`, since nothing restarts an engine on the main thread, and neither native build is in `files`, since "Keep for later" and "Generate logs" need the kernel.

## How it measures

- **The same for all builds:** the file's bytes (the generator's seeded logs), the file input, the server ([serve.ts](../scripts/serve.ts), with its policy header), production builds, and one probe script ([probe.ts](probe.ts)).
- **One page at a time,** each in a browser and a fresh persistent profile of its own, on a disk. Each round runs the builds in another order, and reads the file once first, so every build opens it from the disk cache.
- **Nothing outside the page polls it during a parse.** The probe watches the page's own `data-` attributes and hands its readings over once, at the end.
- **The parse clock** starts at the file input's `change` event, so it includes handing the file to the engine. It ends when the page shows the whole file parsed, which the engine sends at once. The engine's first pass over the file is the parse, so it has no figure of its own. In the Isoloop build the `File` crosses the bus; in the native builds it's a function call or a `postMessage`. "First progress" is the figure that includes that step.
- **The query is the page's default:** none, so the output is every line. The typed text isn't a valid query at any length, so typing publishes no plan. Each key changes the error line, which repeats the text.
- **A change has two times:** when the page's DOM had it ("on the page"), and when the browser was about to paint the frame that shows it ("painted"). The first output row, the text after a key and a page read are all stamped by the same code in every build, and the summary has both times. The builds change the page at different points of a frame: the native ones mostly before it, the Isoloop one in an animation frame, which the same frame paints. So "on the page" leaves out a native build's wait for its frame and has the Isoloop build's in it, and "painted" has both.
- **A key counts from when it was sent,** on the page's clock. Firefox stamps a key event only when the main thread gets to it, so the event's own time would leave out the wait. Keys go out by the clock, whether or not the page keeps up, at a slightly uneven pace: at an even 100 ms every key would land at the same point of a 60 Hz frame. Firefox draws a frame right after a key, where Chromium waits for the next one, so key figures are compared within a browser, not between the two. In Chromium 158, while a page keeps drawing frames, as it does here, a worker's message sent after a key also reaches the page only once that next frame is drawn, so text that comes from a worker is painted one frame later at the earliest. The figures include that frame. [`reply-after-key.load.spec.ts`](../e2e/reply-after-key.load.spec.ts) shows it on a page with an input, a worker and a running frame loop and no Isoloop, and shows it gone with Chromium's feature `DeferRendererTasksAfterInput` turned off. It covers the Chromium that Playwright ships, headless.
- **A page read** is a jump to a part of the file the viewer hasn't read, from when the jump was due to when every row has its text, on the page and painted. **Late frames** are the page's own frames that come over 25 ms after the one before, the plant dashboard's cut-off: in the Isoloop build a frame can be on time while the viewer's rows are still on their way, and the page-read figure covers that part. The jumps are 100 ms apart, which is six frames at 60 Hz, and a read ends at a frame, so a round's median moves in steps of a frame. The summary therefore also counts how many of the page's own frames each read took.
- **CPU** is seconds per parse, from the pages that only parse: the main thread, all the page's threads, and beside them the browser's own process, which does the file storage work. **Peak memory** is the highest of four samples a second (PSS), with the kernel's own peak (RSS) beside it. Under 10 samples, as in a parse of 1 or 10 MiB, there's no sampled peak. Both are read in Chromium on Linux only: Firefox has no such figures here.
- **The two readers** are measured on a build of their own (`pnpm build:compare`). It's the Isoloop build with one line more, which opens the kernel's inspection feed to the page ([compare-feed.ts](../src/compare-feed.ts)); the published build has no such opening, and the build fails if it does. The values each reader received are the bus's own totals from the feed. The messages, and the records missed in gaps, come from a counting script put in front of the served scripts ([messages.ts](messages.ts)), so these pages give no times. A round where the two sources disagree is left out. The engine publishes its counts at most every 100 ms during the parse, and once more at its end, so about 10 records a second at most on a long parse.
- **Runs left out:** a round's builds run again when one of them had something happen to it that the pass didn't do: a plan published, a restart, a worker started, topics kept in memory only, an error, or a crash that came more than 10 points of the file past the set share. The summary lists them. Each page is written as it ends and the summary after every set of builds, so a run cut short keeps what it had: pages of a round that never finished are under "Runs left out", and a pass, browser or size with no page is named too. A page's file that can't be read, as a full disk can leave, is skipped and named at the end. After the third try the round is dropped, and the tables say "4 of 5" by each figure that has fewer rounds than asked. For the two readers, the summary also counts the tries left out because the two sources disagreed.
- **A build that stops is a result.** It's kept, listed under its table, gives no figures, and isn't run again for its own sake; when its round is left out because of another build, the stop is listed under "Runs left out" only, and the figures of the round that replaced it don't show it. Read both. It's a stop when the page says so (the status bar's "The engine stopped: …", or a parse that was refused or gave up), when the page crashes or stops answering, and when the parse, a keep or a generate takes longer than `--timeout-s`: every build gets the same time, and running it again would drop the slowest build's rounds and keep the others'.
- **A browser or runner that fails is no result.** A browser that doesn't launch, a page that doesn't load, an inspection feed that doesn't answer and any other error leave the round out, and it runs again.
- **The policy** each page and its scripts are served with is in `run.json`, for the three published builds and for the two readers' own build. The run stops before its first page when one has no policy, or when the readers' build has another than the published Isoloop build.

`summary.md` gives each build's median over the rounds, with its lowest and highest round, and the differences within each round. The pages' own readings are in the files beside it.

`loaded.json` lists the scripts each build's page loads, with their sizes, and the bytes in the remotes' files that come with the topic definitions: the `@isoloop/*` code, and Zod, which the topics' schemas are written with. The native pages load it and build the schemas, but never publish or read a topic.

## On the bench machine

[bench-run.sh](bench-run.sh) runs it in a container. A guard process in a session of its own does the work, and the script you start only shows its log and holds a pipe to it. When the script ends in any way, `kill -9` included, or after 8 hours (`BENCH_LIMIT`), the guard stops the container and turns bench mode off. A closed SSH session doesn't end the script. Four things are outside the guard's reach:

- A `bench-mode off` that fails or hangs. The log says "BENCH MODE IS STILL ON": run `sudo -n bench-mode off`.
- `kill -9` to the guard's helper shell while bench mode is being switched. The log says "CHECK BENCH MODE": run `sudo -n bench-mode off`.
- A Docker that doesn't stop the container in about 3 minutes. Bench mode goes off, and the log names the container: `docker rm -f <name>`.
- The guard itself ended by `kill -9` (`pkill -9 -f bench-run.sh` does it) or a power cut. Nothing says so: run `sudo -n bench-mode off`, and `docker rm -f` for any `editor-compare-…` container.
