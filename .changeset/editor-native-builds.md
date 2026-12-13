---
'editor': patch
---

Two native builds of the editor, with no kernel: plain native at `/native/`, with both parts on the main thread and the engine's output written through a worker, and native + worker at `/native-workers/`, with the engine in a worker of the page's own. Both show the same progress, pages and errors as the Isoloop build, and don't offer "Generate logs" or "Keep for later". With the engine on the main thread, when a writer worker fails and the next one fails too, the first one that works now removes the output files both left.
