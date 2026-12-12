---
'editor': patch
---

Two tabs that finish generating the same file at once no longer risk replacing the file the first one has open, and a failed generation removes its part-written file within a few seconds instead of leaving it until the next tab starts.
