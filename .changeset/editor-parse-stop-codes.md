---
'editor': patch
---

A parse that stops now always says why on the page: storage is full, or another error stopped it. Before, only a file open in another tab showed a message, and a full quota left the last progress showing as if the parse were still running. The stop shows how far the parse got, not the last progress sent before it. A stopped parse stays stopped until the file is opened again; a new query doesn't restart it, even one sent just as the parse stopped.
