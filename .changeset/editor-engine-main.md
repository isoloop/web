---
'editor': patch
---

With the engine on the main thread (`?engine=main`), the editor now shows the input and output lines: the page passes the editor's page requests to the engine. The engine there writes its output to the browser's storage through a writer worker, as the engine in an isolate does directly, so output held by another tab, or storage that runs out, stops the parse with the same messages.
