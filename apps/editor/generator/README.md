# Editor generator

The large-file editor's test files (M9, [plan](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-large-file-editor.md), decision 5): a headless isolate that writes seeded NDJSON logs, then publishes the file on `file.opened`. The [shell](../shell/) spawns one per file, passing what to make as the isolate's `config`, and stops it once the file is published. It isn't a Module Federation remote: the shell builds it with `@isoloop/vite` (`./generator.ts?isolate`).

## What it writes

[`src/logs.ts`](src/logs.ts) makes the lines a chunk of 1 MiB at a time, so a 200 MiB file is never in memory whole: a timestamp, a level, a service, a region, a message (with a few 2- and 3-byte characters), an `http` object for the `api` and `gateway` services, and a `user` object on some lines. One line in 10,000 is cut short, as a crashed writer leaves it, so the error list has something to show. The same seed and size always give the same bytes. A file stops at the last whole line that fits its size, so it never passes it.

The engine's conformance fixtures have a generator of their own ([`../engine/src/contract/fixtures/generate.ts`](../engine/src/contract/fixtures/generate.ts)). Its bytes are pinned by hashes, and it carries edge cases a file for the page doesn't need.

## Where it writes

- **With OPFS:** to `editor/files/logs-<size>mib-seed<seed>.ndjson`, through a sync access handle in its worker (decision 9), and `file.opened` carries the `path`. It writes under a part name first (`part-<id>-<name>`, `partFileName` in `editor-contracts`) and renames the file once whole (`move(directory, name)`, the form all three engines take), so a write cut short by a crash or a closed tab never shows under the final name. When another tab finished the same file meanwhile, that one stays and the part goes: the same size and seed give the same bytes, and the other tab may have it open. The check and the rename run under an exclusive Web Lock, `editor-generate:<name>`, since `move` replaces a file that's there: no other tab's rename comes between them. The file stays there for a reload, until "clear stored files".
- **Without OPFS** (WebKit's temporary sessions, decision 28): in memory, and `file.opened` carries the `File`. Past `MEMORY_MAX_BYTES` from `editor-contracts` (60 MiB, decision 28's "60 MB") it refuses, so the page offers 1, 10 and 60 MiB there, and 200 MiB only with OPFS.

The sizes are 1, 10, 60 and 200 MiB (`SIZES_MIB`). The shell checks `navigator.storage.estimate()` before it spawns the generator for OPFS (decision 29).

A generator that fails throws, so the kernel restarts it and, after its retries, marks it `failed`. A write that fails removes its part. A restarted generator opens its part again once the killed worker lets go of it (`openHeld`). The shell shows the message, and removes any part a closed tab left, and the failed generator's own part once the killed worker lets go of it, trying for about 5 s.

## Scripts

- `pnpm test`: the lines, the chunks, the sizes, the config check, and the writes to a sync access handle and to memory
- `pnpm typecheck`

Not versioned (in changesets' `ignore` list): the editor app is, as `editor-v*`.
