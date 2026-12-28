---
'editor': patch
---

When the engine crashed just as a query without a count finished, the output could drop the lines it had loaded and show "60,000 lines" over blank rows. They stayed blank if the engine couldn't read the file again, or was down after its fourth crash in a row. The loaded lines now stay until the engine answers with lines again.

"The engine isn’t answering; lines will show when it does." could also stay on the page although every line in view had loaded, when a request for lines scrolled past got no answer. It now shows only while lines in view are missing.
