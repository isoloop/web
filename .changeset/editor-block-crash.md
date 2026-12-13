---
'editor': patch
---

The editor has block and crash controls for each part, in every build. Block keeps a part busy for 3 s on the thread it runs on. Crash ends a part's worker in the Isoloop build, and Isoloop restarts it. In the native + worker build, the page starts a new engine worker from the last checkpoint. An engine on the main thread stops the parse, and nothing restarts it. An editor on the main thread shows why through an error boundary until a reload. The status bar counts the engine's restarts, and says a part stopped, not that it didn't start, when it fails after starting.
