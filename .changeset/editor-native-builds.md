---
'editor': patch
---

Two native builds of the editor, with no kernel: plain native at `/native/`, with both parts on the main thread and the engine's output written through a worker, and native + worker at `/native-workers/`, with the engine in a worker of the page's own. Both show the same progress, pages and errors as the Isoloop build, and offer no "Generate logs" or "Keep for later". A writer worker that fails after another failed one now still removes the output files the first one left.
