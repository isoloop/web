---
'editor': patch
---

After the engine's worker crashed four times in a row it stays down, and a `| count` query that was still reading the file left a count of only part of the file in the output, as if it were final. The output now shows no lines for that count, under the heading "Lines not shown", as after any other stop. A count that had read the whole file stays, unless a restarted engine was counting it again, and so do the lines of a query with no count. The status bar still says why the engine stopped, and the editor's message from an earlier stop, such as "Open the file again to start over", no longer shows.
