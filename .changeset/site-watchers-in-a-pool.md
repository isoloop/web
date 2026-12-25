---
"site": patch
---

The watchers entry on `/features/` covers pools: the isolates in a pool share one watch per topic, the values they get are frozen, and one that is slow with a view is skipped. `/how-it-works/` says that a pool's worker has one more bus port, for its members' watchers, and which watched values can still be changed.
