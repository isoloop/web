---
"site": minor
---

The bus entry on `/features/`, the bus steps of `/how-it-works/` and "What Isoloop can't hide" cover adaptive delivery: a busy stream reaches a subscriber in groups, an idle subscription gets a record at once, and `KernelConfig.bus.delivery` (experimental) sets the window and the cap. The bus entry also says that publishes an isolate makes together reach the bus as one message, and each still settles on its own. The devtools entry says the Bus tab shows the delivery window and cap and two delivery columns when `KernelConfig.bus.delivery` is set, and that the inspection feed carries the new experimental delivery and port figures.

The bus entry on `/features/` also carries the M10 measurements: records a second delivered with 10 subscribers, in two paragraphs, for bursts and for one record at a time, and the message counts on the plant and markets dashboards, each with device, build and date.
