---
'editor': patch
---

With the engine on the main thread (`?engine=main`), the editor now shows the input and output lines: the page answers the editor's page requests for the engine. The engine there keeps its output in the browser's storage through a small worker, as it does in its own worker, so a file whose output another tab holds, or storage that runs out, stops the parse with the same message.
