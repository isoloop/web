---
'editor': patch
---

In the Isoloop build, the page publishes the open file and the query again after a crash of the bus's worker, and a running engine publishes its progress, counts, errors and checkpoint again. Before, the new bus held none of them, so an engine that restarted later stayed at "0 lines, 0% parsed" and an editor that restarted said "No file yet", with no message. A running parse carries on and a stopped one stays stopped. The shell's README lists what a bus crash can still lose.
