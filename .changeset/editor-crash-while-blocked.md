---
'editor': patch
---

Crashing the engine while it was blocked no longer leaves the parse stopped with "This file is open in another tab" in Chromium: the restarted engine waits up to about 5 s for the crashed engine's hold on its output file to end, then resumes from its checkpoint. When another tab really holds the file, the message now comes after that wait.
