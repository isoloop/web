---
"site": minor
---

The bus entry on `/features/` covers request and reply, experimental: a topic with a `reply` schema takes requests, an isolate answers with `ctx.bus.reply`, and the page can answer with `kernel.respond` for work that has to run on the main thread. The bus step of `/how-it-works/` says the page can answer requests too.
