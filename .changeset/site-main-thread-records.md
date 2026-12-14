---
"site": patch
---

The bus entry on `/features/` and the bus parts of `/how-it-works/` say which records reach the main thread: the page’s own, those it publishes and those on topics it subscribes to or answers. The bus entry says a caller can’t tell whether an isolate or the page answered, and the runtime diagram says the main thread runs the host app as well as the kernel.
