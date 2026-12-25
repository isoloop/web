---
'editor': patch
---

When the engine's worker crashed four times in a row and stayed down while a `| count` query was still reading the file, the output kept a count of only part of the file, as if it were final. The output now shows no lines for that count, and its heading says "Lines not shown", as after any other stop. The status bar says why the engine stopped. A count that had read the whole file stays, and so do the lines of a query with no count.
