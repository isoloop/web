---
'editor': patch
---

When the engine crashed just as a `| count` or `| count by` query finished, the output could say "1 lines" over an empty row, and the final count never came. It now says "Lines not shown" with no row, once the restarted engine has stopped without a count or the engine is down after its fourth crash in a row. If an engine counts the file again, the count comes back. A count whose final lines had arrived stays. The lines of a query with no count now stay too: the output used to drop the ones it had when the query finished, and a crash at that moment left the rows blank.
