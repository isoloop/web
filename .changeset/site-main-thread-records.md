---
"site": patch
---

The bus entry on `/features/` and the bus parts of `/how-it-works/` say which records cross the main thread: an isolate’s records don’t, and records the page publishes itself or that are on topics it subscribes to or answers do. The bus entry says a caller can’t tell whether an isolate or the page answered, and the runtime diagram’s steps say the main thread also runs the host app’s `kernel.subscribe` callbacks and `kernel.respond` handlers.
