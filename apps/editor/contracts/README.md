# Editor contracts

The large-file editor's topics (M9, decision 10), in one module that the bus worker imports by URL, the [shell](../shell/) imports for `contracts.list`, and both remotes import for the topic refs and their types (`Progress`).

| Topic | Retention | Written by | Read by |
| --- | --- | --- | --- |
| `file.opened.v1` | last 1, memory | the shell, the generator | the engine |
| `query.v1` | compacted, key `current` | the editor | the engine |
| `parse.progress.v1` | compacted, key `current` | the engine | the shell (`kernel.watch`), the editor (`useWatch`) |
| `parse.stats.v1` | compacted, key `current` | the engine | the editor (`useWatch`) |
| `parse.errors.v1` | last 1,000 | the engine | the editor (`subscribe`) |
| `parse.checkpoint.v1` | compacted, key `current` | the engine | the engine, after a restart |
| `results.page.v1` | last 64, requestable | the editor asks, the engine replies | the editor |

Records on the compacted topics are published with the key `CURRENT` (`'current'`), and watchers read that key: compaction keeps the newest record per key and never removes a record with no key, so a keyless publish would grow the log for the page's life.

The shapes are the engine contract's ([`../engine/src/contract/`](../engine/src/contract/)), and `contracts.test.ts` checks that they agree. The schemas call `z.config({ jitless: true })` (decision 31), since the app's CSP has no `'unsafe-eval'`.

- [`src/grants.ts`](src/grants.ts): what each remote's isolate may publish and read.
- [`src/bus.ts`](src/bus.ts): `EditorBus`, the bus calls a remote's code uses, which both an isolate's `ctx.bus` and the shell's kernel have, so the same code runs on the main thread and in an isolate.

Not versioned (in changesets' `ignore` list): the editor app is, as `editor-v*`.
