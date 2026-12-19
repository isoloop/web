---
'editor': patch
---

In Chromium, pressing the engine's Crash during a block could stop the parse with "This file is open in another tab" when no other tab was open. The restarted engine now waits up to about 5 s for its output file and carries on with the parse. When another tab does hold a file as it opens, the message shows after that wait.
