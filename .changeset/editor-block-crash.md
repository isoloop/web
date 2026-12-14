---
'editor': patch
---

The editor has block and crash controls for each part, in every build. Block keeps a part busy for 3 s on the thread it runs on. In the Isoloop build, Crash ends a part's worker and Isoloop restarts it. In the native + worker build, the page starts a new engine worker from the last checkpoint. In both, a fourth crash in a row stops the part. An engine on the main thread stops the parse, and nothing restarts it. An editor on the main thread shows why through an error boundary until a reload. The status bar counts the engine's restarts, and says so when a part that had started has stopped. A failed engine no longer shows as starting.
