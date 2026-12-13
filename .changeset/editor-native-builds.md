---
'editor': patch
---

The editor has two native builds, with no Isoloop kernel. `/native/` runs the editor and the engine on the main thread, and `/native-workers/` runs the engine in a worker the page starts itself. Both show the same progress, pages and errors as the Isoloop build, and don't offer "Generate logs" or "Keep for later". The status bar now names the build. With the engine on the main thread, output files left by two writer workers that failed in a row are now removed.
