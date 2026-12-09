# Editor engine

The large-file editor's engine remote (M9, [plan](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-large-file-editor.md)). It holds the `Engine` contract, its conformance suite and a stub engine (task A2), and the remote: built with Rsbuild and `@module-federation/rsbuild-plugin` with an ES module entry (`pnpm build`), it exposes `./Engine` for the main thread and `./Engine.isolate`, a headless isolate (task A1). For now the remote only publishes an empty `parse.progress`; the TypeScript engine (A3) comes next. The shell that loads it is [`../shell`](../shell/).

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

## The conformance suite

[`src/contract/conformance.ts`](src/contract/conformance.ts) runs against any engine. From the engine's test file:

```ts
import { describeEngineConformance } from '../contract/conformance.ts';
import { createMyEngine } from './my-engine.ts';

describeEngineConformance('my engine', createMyEngine);
```

It checks a hand-written file with every expected result written out ([`small.ts`](src/contract/fixtures/small.ts)), edge cases (an empty file, no final newline, a character split across a 1 MB read, pages over the size cap, bad arguments, the stats cap), and three generated files, 1 MB, 10 MB and a 1 MB "wide" one whose stats maps pass the cap before the crash: stats, errors, the input, thirteen plans' output, a plan set before the file and one changed mid-parse, page reads during the parse, slices near 10 ms, a restart from a checkpoint, and two crashes in a row.

## The fixtures

No large file is committed. [`generate.ts`](src/contract/fixtures/generate.ts) makes seeded NDJSON logs (timestamps, levels, services, messages with 2-, 3- and 4-byte characters, nested `http` and `user` fields, numbers written as `1.50`, `5e2` or past 2^53, a few objects where a service name goes, some `\r\n` endings, blank lines, cut-short records and JSON that isn't an object). The wide file adds hundreds of levels, services and keys, some of 64 or 65 UTF-16 code units and some integer-like. [`expected.json`](src/contract/fixtures/expected.json) holds each file's SHA-256 and, per plan, the output's line count, SHA-256 and first lines, worked out by the plainest code there is ([`oracle.ts`](src/contract/fixtures/oracle.ts)). The suite checks the generated bytes against the hash first, so a change to the generator can't pass unnoticed.

After a deliberate change to the generator, the plans or the rules, write the file again and say why in the PR:

```sh
pnpm fixtures:expected
```

## The stub engine

[`src/stub/`](src/stub/) is the plainest engine that passes the suite, so the suite is checked before the real engine exists. It keeps everything in memory and isn't for files past a few tens of MB.

## Scripts

- `pnpm build`: the remote, in `dist/`
- `pnpm test`: the suite against the stub, and the oracle against `expected.json`
- `pnpm typecheck`
- `pnpm fixtures:expected`: write `expected.json` again
