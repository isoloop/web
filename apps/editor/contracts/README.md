# Editor contracts

The large-file editor's topics (M9, decision 10), in one module. The bus worker imports it by URL to check records; the [shell](../shell/) and both remotes import it for the topic refs, the `CURRENT` key and their types (`Progress`), and the shell also passes its list to `createKernel`.

| Topic | Retention | Written by | Read by |
| --- | --- | --- | --- |
| `file.opened.v1` | last 1, memory | the shell, the generator | the engine |
| `query.v1` | compacted, key `current` | the editor | the engine |
| `parse.progress.v1` | last 1, no key | the engine | the shell (`kernel.watch`), the editor (`useWatch`) |
| `parse.stats.v1` | last 1, no key | the engine | the editor (`useWatch`) |
| `parse.errors.v1` | last 1,000 | the engine | the editor (`subscribe`) |
| `parse.checkpoint.v1` | compacted, key `current` | the engine | the engine, after a restart |
| `results.page.v1` | last 64, requestable | the editor asks, the engine replies | the editor |

Records on the compacted topics (`query.v1`, `parse.checkpoint.v1`) are published with the key `CURRENT` (`'current'`): compaction keeps the newest record per key and never removes a record with no key, so a keyless publish would grow the log for the page's life. `parse.progress.v1` and `parse.stats.v1` are keyless and keep their last record only, so watchers read the key `null`.

The shapes are the engine contract's ([`../engine/src/contract/`](../engine/src/contract/)), and `contracts.test.ts` checks that they agree. The stats on `parse.stats.v1` and in the checkpoint are refused when a map (`byLevel`, `byService`, `fields`) has more than 256 keys or a key longer than 64 UTF-16 code units, the cap the engine keeps them to. The schemas call `z.config({ jitless: true })` (decision 31), since the app's CSP has no `'unsafe-eval'`.

- [`src/grants.ts`](src/grants.ts): what each remote's isolate may publish and read.
- [`src/bus.ts`](src/bus.ts): `EditorBus`, the bus calls a remote's code uses (`publish`, `subscribe`, `watch` and `respond`), so the same code runs on the main thread and in an isolate. `respond(topic, handler)` answers a requestable topic: the handler gets the request's value and `{ id, from, via, key, signal }`, and what it returns is the reply. `fromIsolateBus(ctx.bus, signal)` builds it on `ctx.bus` subscribe and reply; `fromKernel(kernel)` passes the kernel's calls through, and its `respond` answers nothing until the kernel has `kernel.respond`.

Not versioned (in changesets' `ignore` list): the editor app is, as `editor-v*`.
