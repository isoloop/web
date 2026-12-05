---
"site": minor
---

The bus entry on `/features/`, the bus steps of `/how-it-works/` and "What Isoloop can't hide" cover adaptive delivery: a busy stream reaches a subscriber in groups, an idle subscription gets a record at once, and `KernelConfig.bus.delivery` (experimental) sets the window and the cap. The bus entry also says that publishes an isolate makes together reach the bus as one message, and each still settles on its own.
