---
'editor': patch
---

When the engine crashed just as a `| count` or `| count by` query finished, the output could say "1 lines" over an empty row, and the final count never came. It now says "Lines not shown" once no final count can come: the restarted engine stopped without one, or the engine is down after its fourth crash in a row. A count whose final lines had arrived stays, and an engine that counts the file again brings the count back.

A query with no count keeps the lines it has loaded when it finishes. The output used to drop them and ask again, so a crash at that moment left blank rows.
