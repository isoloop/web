---
'editor': patch
---

With the engine on the main thread (`?engine=main` and the Native build), a `| count` query that ran into a lost output writer could show `{"count":0}` as the output's first line, next to the message that the parse stopped. The output now shows no line for a count that was never made. A count made before the loss stays.
