---
'editor': patch
---

When the engine goes down for good before any file was opened, the editor says "The engine stopped. Reload the page to start it again." Before, only the status bar said so, and the editor still said "Engine: ready". A file opened afterwards keeps the message. This is in the default build and in Native + worker.
