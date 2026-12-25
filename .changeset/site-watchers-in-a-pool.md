---
"site": patch
---

The watchers entry on `/features/` covers pools: the isolates in a pool share one watch per topic, the values they get are frozen, and an isolate that is slow with a view, without blocking the pool's worker, is skipped. `/how-it-works/` says that a pool's worker has one more bus port, for its members' watchers, and which watched values can still be changed.
