---
'editor': patch
---

When the engine crashed just as a query without a count finished, the output could drop the lines it had loaded and show "60,000 lines" over blank rows. They stayed blank if the engine couldn't read the file again, or was down after its fourth crash in a row. The loaded lines now stay until the engine sends them again.
