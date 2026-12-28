---
'editor': patch
---

The shell runs under React's StrictMode. In a development build its effects run twice, so an isolate is spawned, stopped and spawned again at once under the same id, and keeps its bus connection.
