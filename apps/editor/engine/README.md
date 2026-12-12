# Editor engine

The large-file editor's engine remote (M9, [plan](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-large-file-editor.md)). It holds the `Engine` contract, its conformance suite and a stub engine (task A2), the TypeScript engine (task A3), and the remote: built with Rsbuild and `@module-federation/rsbuild-plugin` with an ES module entry (`pnpm build`), it exposes `./Engine` for the main thread and `./Engine.isolate`, a headless isolate (task A1). The remote runs the TypeScript engine on the editor's topics. The shell that loads it is [`../shell`](../shell/).

## The contract

[`src/contract/engine.ts`](src/contract/engine.ts) is the interface every engine implements, now and later (decisions 13 and 32): `open` a file (a `Blob`, from a dropped `File` or OPFS), optionally from a checkpoint; `query` a plan; `parse` in slices of at most 10 ms; `page` the input or the output in pages under 256 KiB as the bus counts them; `close`. It knows nothing of the bus: the engine's isolate maps topics onto these calls. The contract stays in this app and isn't published.

[`src/contract/plan.ts`](src/contract/plan.ts) is the query plan, shaped like isoloop ADR 0024's: `filter` (field equals a value, all must match), `map` (pick fields), `groupBy` with `aggregate` (`count`). `checkPlan` says why a plan can't run. The query box (A4) compiles its pipe syntax to it. [`src/contract/source.ts`](src/contract/source.ts) finds a value's source text in a line, which output is written from.

The rules an engine must keep, in short:

- The input is NDJSON. Lines are split on `\n`, a `\r` before it and a leading byte-order mark are dropped, and a final `\n` doesn't start a line.
- A blank line is neither a record nor an error. A line that isn't JSON is `invalid_json` (plain-text log lines included); JSON that isn't an object is `not_an_object`.
- A record is a JSON object by the JSON grammar, not by any one parser: a lone-surrogate escape is valid, an out-of-range number such as `1e400` is valid, groups as ±Infinity (`1e400` and `1e999` are one group) and matches no filter, since a plan can't carry Infinity, the last of duplicate keys wins, and source text is taken after UTF-8 decoding.
- Filters compare strictly (`500` isn't `"500"`), numbers by value as doubles (`500`, `500.0` and `5e2` are equal), strings after unescaping. `eq: null` matches only an explicit `null`, not a missing field.
- Output keeps file order, and values are written as their source text in the line, never re-serialised: `1.50`, `5e2` and integers past 2^53 stay as written, so every engine gives the same bytes. Filter-only plans output the lines as they are.
- Groups come in the order their first record does, never sorted. Values group by value, as filters compare them, and a group's line shows its first record's source text. A missing value, an explicit `null`, an object and an array all group as `null`, written as the literal `null`. Parse stats don't depend on the plan.
- Each stats map (`byLevel`, `byService`, `fields`) keeps at most 256 keys: the first distinct ones in the file, and within a line in the order the keys are written (`Object.keys` lists integer-like keys first, so it isn't that order). A key longer than 64 UTF-16 code units is never kept. A count for a key not kept goes to `other.byLevel`, `other.byService` or `other.fields`, one per occurrence. The stats stay near 105 KiB, under the 256 KiB a record may be, checkpoint included. Which keys are kept depends only on the file; the order of a map's keys isn't part of the contract.
- A count with no `groupBy` is always one line, `{"count":0}` when nothing matches, there from the first `parse`. A `groupBy` with nothing matched has no lines, and `groupBy: []` is refused.
- A restart from a checkpoint reports no error twice; stats, `progress.bytes` and `progress.lines` carry on from the checkpoint and never go below it, nor does the checkpoint, which stays at the one resumed from while the engine reads again below it, in `parse`'s 10 ms slices, never inside `open`. Page totals may lag `progress.lines` until done. `progress.reparsedBytes` counts the bytes read again below the checkpoint, from 0 at each `open`. Pages and output end up as if there had been no crash.
- `progress.outputBytes` is the input bytes the current plan's output is made from so far: the output has every record before that byte and none after (decision 88). It starts again at 0 when `query` sets a plan and at each `open`, so it can be below `progress.bytes` while the output is made again, never goes down under one plan and file, and equals `progress.bytes` when the step says `done`. The output viewer's scroll range follows it past 200,000 output lines.

## The conformance suite

[`src/contract/conformance.ts`](src/contract/conformance.ts) runs against any engine. From the engine's test file:

```ts
import { describeEngineConformance } from '../contract/conformance.ts';
import { createMyEngine } from './my-engine.ts';

describeEngineConformance('my engine', createMyEngine, {
  withMemoryCap: (maxBytes) => createMyEngine({ memoryMaxBytes: maxBytes }),
});
```

It checks a hand-written file with every expected result written out ([`small.ts`](src/contract/fixtures/small.ts)), edge cases (an empty file, no final newline, a character split across a 1 MB read, pages over the size cap, bad arguments, the stats cap), and three generated files, 1 MB, 10 MB and a 1 MB "wide" one whose stats maps pass the cap before the crash: stats, errors, the input, thirteen plans' output, a plan set before the file and one changed mid-parse, page reads during the parse, slices near 10 ms, a restart from a checkpoint, and two crashes in a row. `withMemoryCap` gives it an engine with a small memory cap, to check output and groups past it.

## The fixtures

No large file is committed. [`generate.ts`](src/contract/fixtures/generate.ts) makes seeded NDJSON logs (timestamps, levels, services, messages with 2-, 3- and 4-byte characters, nested `http` and `user` fields, numbers written as `1.50`, `5e2` or past 2^53, a few objects where a service name goes, some `\r\n` endings, blank lines, cut-short records and JSON that isn't an object). The wide file adds hundreds of levels, services and keys, some of 64 or 65 UTF-16 code units and some integer-like. [`expected.json`](src/contract/fixtures/expected.json) holds each file's SHA-256 and, per plan, the output's line count, SHA-256 and first lines, worked out by the plainest code there is ([`oracle.ts`](src/contract/fixtures/oracle.ts)). The suite checks the generated bytes against the hash first, so a change to the generator can't pass unnoticed.

After a deliberate change to the generator, the plans or the rules, write the file again and say why in the PR:

```sh
pnpm fixtures:expected
```

## The TypeScript engine

[`src/ts/`](src/ts/) is the engine the remote runs. It passes the suite ([`ts-engine.test.ts`](src/ts/ts-engine.test.ts)).

- It reads the file in 1 MB pieces with `slice().arrayBuffer()`, more than one for a line that ends past a piece, and keeps no line in memory: a line index holds where each line ends, 8 bytes a line, and an input page is read back from the file through it.
- Each line is parsed once, with `JSON.parse`, which reads a record as the contract does: lone surrogates, `1e400` and duplicate keys included. Stats count keys through `Object.keys`, and the line's keys are read in the order written only for the record that takes `fields` past 256 keys, the one case where that order decides which are kept.
- The output of a plan without an aggregate goes to OPFS, `editor/output/<file id>.ndjson`, through a sync access handle opened for each write or page and closed after it. Opening another file removes the last one's output file, unless another tab holds it: then the file stays, and the new file opens all the same (the shell removes files left by tabs that have closed or crashed; see its README). Where there is no sync access handle (the main thread, or no OPFS, as in WebKit's temporary sessions) it stays in memory; whether the main thread should write OPFS another way is task A7's call. An aggregate's groups always stay in memory. Output in memory, or groups, past `MEMORY_MAX_BYTES` from `editor-contracts` (60 MiB of UTF-8, decision 28's "60 MB") are dropped: output pages are then empty, with a `total` of 0 and `unavailable: 'over_memory_cap'`, while stats, errors and input pages go on. A plan whose output fits again has it back.
- A parse slice keeps time to write its output, from what the last writes took per line, but never more than half the slice, so a write that costs more than a slice whatever its size (opening a sync access handle can) still leaves half of each slice to parsing.
- A new plan builds the output again from the first line, reading the parsed lines back from the file.
- After `open(input, from)` it reads the file again from its start, rebuilding the line index and the output, and counts nothing below `from.line` a second time. `progress.reparsedBytes` is the bytes read again so far, up to `from.offset`.

## On the bus

[`src/remote/start.ts`](src/remote/start.ts) wires the engine to the topics, the same on the main thread and in an isolate:

- `parse.checkpoint`, `query` and `file.opened` are read from `earliest`, in that order, so a restarted engine gets its checkpoint, the plan and the file back from the bus and resumes. An isolate's subscriptions share one port, which delivers in order. A checkpoint for the open file that arrives later, ahead of the parse, opens the file again from it, unless the parse has stopped on an error (below); one for another file is dropped. A file published with `path` is read from OPFS. Before it opens a file, the engine reads the checkpoint on the bus with a `watch` on `parse.checkpoint`, so its first publish is never below it. If that first view hasn't come 1 s after a file arrives, the engine logs a warning and opens the file without it. That happens when the watch is refused, or when its code is slow or fails to load. Until a view comes the engine publishes no checkpoint short of the file's end, so the checkpoint on the bus never goes back. Progress and stats start from where it opened the file. A restart meanwhile resumes from the checkpoint already on the bus, or from the start when there is none, and reports the errors since then again. A view or checkpoint that arrives later, ahead of the parse, opens the file again from it, unless the parse has stopped on an error.
- It parses in slices of at most 10 ms, one engine call at a time, so a `results.page` request waits at most a slice.
- `parse.errors`, then `parse.progress`, `parse.stats` and `parse.checkpoint` (key `current`) go out together, at most every 100 ms, and once more when the parse is done. Once the engine stops or another file opens, what's left of the old file's publishes goes unsent. Only the errors of a file's first 100 lines with errors go out (decision 91; `ERRORS_PER_FILE` from `editor-contracts`, kept by `firstErrors` in [`start.ts`](src/remote/start.ts)): a step's stats count the file's errors so far, and a restarted engine resumes them from the checkpoint, so the limit holds across a restart. `parse.stats` counts every one. So a plain-text log, where every line is `invalid_json`, puts 100 errors on the bus, not one per line, and the topic, which keeps the last 1,000, holds the open file's. The errors go out with the checkpoint past them, handed to the bus in one task, so an engine that crashes and resumes from the checkpoint on the bus reports none of them again; one that resumes from an older checkpoint, as above, reports those since it again. So `parse.errors` is at least once: a reader keeps one entry per line.
- Any error that stops a parse publishes `parse.progress` with a `blocked` code, which the editor shows, so no stop is silent. It carries the progress the parse had: the state of the last slice that went through goes out first, with its errors, stats and checkpoint. When another tab holds the output file (opening its sync access handle fails with `NoModificationAllowedError`, or `InvalidStateError` in WebKit), the code is `open_elsewhere`, and the engine answers no more pages for that file. When storage runs out, the code is `no_space`: the `Engine` contract says an engine then throws a `DOMException` named `QuotaExceededError`, and a write through a sync access handle that comes back short, as Firefox's does at the quota, throws one too (`writeAll`). Any other error is `failed`. After those two, pages are still answered from what the engine has: input pages while the file can still be read (none after a stop while opening it, or once it can't be read), and output pages with the output made before the stop. A stopped parse stays stopped until the next `file.opened`: a new plan isn't applied then, since nothing would rebuild the output, and the next open applies it. That holds for a plan that arrives while the slice that fails is still running too. Nor does a later checkpoint open the file again; one that arrives before the stop, ahead of the parse, opens it again as usual. The engine doesn't retry the stopped parse. A restarted engine starts without the code, gets the file and the checkpoint back from the bus, and parses again from there. The plan it parses under is the newest on `query`, a plan held during the stop included. Each open has a fresh id (`newFileId`), so two tabs never write the same output file themselves.
- It answers `results.page` with `EditorBus.respond`. A request before a file is open gets an empty page.
- Each `parse.errors` record carries the open file's `id`, as progress does, so the error list keeps one file's errors whatever it reads from the topic. The `Engine` contract's `ParseError` has no `id`.
- Each `parse.progress` carries `outputLines`, the current plan's output line count, read with a page past the output's end in the same engine call as the step, so it pairs with the step's `outputBytes` (0 over the memory cap, where the output has no pages). Once a plan has come on `query`, each record also carries its `planId` (decision 88). The plan's id is taken in the same engine call that sets the plan, and a step carries the id of the plan it was made under, never one that arrived since, so the output viewer can drop a late record of the last plan. The engine runs the plan without the id. The record it publishes when it opens a file, and again with `blocked` when the parse stops, carries the id of the plan applied so far.
- Every `parse.progress` after the first carries the open file's `id` (decision 85), the blocked one included, so the editor can tell a resumed parse from another file, and, once the file is read, its `size`: the blob's, not the one `file.opened` gives (decision 86).
- It answers `file.keep` (decision 84) by copying the open file to `editor/files/kept-<id>-<name>` in 1 MiB pieces, through a sync access handle opened for the copy only, with a turn for the bus between pieces, so pages are still answered. It copies under a part name (`part-<id>-<name>`, as long as the kept name) and renames the file once whole, so a copy cut short by a crash or a closed tab never shows as kept; the shell removes the part. The reply is the `path`. It refuses with `not_open` when the id isn't the open file, `no_opfs` where there is no sync access handle, `no_space` when `navigator.storage.estimate()` leaves too little or a write fails on the quota, and `failed` for any other error, such as a name the browser refuses; a refusal removes what it copied. An id that isn't the open file is `not_open`, even one kept before. For the open file, a request during a copy waits for it, and one after gets the same path: one copy per id. Only the open file's keep is remembered. A refusal isn't remembered, so asking again tries again. A file opened by `path` is already stored, and its path is the answer. Nothing goes on `file.opened` again, and the parse goes on from the `File`.
- At start it publishes an empty `parse.progress`, so the page knows the engine is up. It has no `id`. A restarted engine does it too; its first step then publishes the checkpoint's progress again.

## The stub engine

[`src/stub/`](src/stub/) is the plainest engine that passes the suite. It came first, so the suite was checked before the TypeScript engine existed. It keeps everything in memory and isn't for files past a few tens of MB.

## Scripts

- `pnpm build`: the remote, in `dist/`
- `pnpm test`: the suite against the stub and the TypeScript engine, the engine's own tests, and the oracle against `expected.json`
- `pnpm typecheck`
- `pnpm fixtures:expected`: write `expected.json` again
