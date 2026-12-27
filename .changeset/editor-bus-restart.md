---
'editor': patch
---

In the Isoloop build, a crash of the bus's worker no longer loses the open file and the query. Before, an engine that crashed any time after that left the page at "0 lines, 0% parsed", with no message, until the file was opened again, and an editor that restarted said "No file yet". Now the page and the engine send the new bus what the old one held, so a restarted engine parses the file again under the newest query, and a restarted editor shows the file, its counts and the errors the engine has reported since it last started. A parse that had stopped stays stopped, with the same message. While the engine is up, the bus crash alone no longer clears the summary, or leaves the status bar at "Engine starting".
