---
'editor': patch
---

When the parse stopped on an error partway through a `| count` query, such as when the file changed on disk, the output kept a count of only part of the file, or 0, as if it were final. The output now shows no lines for that count, and its heading says "Lines not shown", also when the parse stops just as the next query or a restarted engine begins to read the file. A count that had read the whole file stays, and so do the lines of a query with no count. One a restarted engine was counting again when the parse stopped goes too. An output over the memory cap no longer draws blank rows while the file is still being parsed.
