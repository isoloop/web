---
'editor': patch
---

The editor shows the query's output next to the file, in the same scrolling list, with a summary of the counts so far and a list of the lines that aren't records. Past 200,000 output lines the output's scrollbar follows the part of the file the rest of the output comes from, so End reaches the last line; a new query starts the output at its top. Output past the 60 MB kept in memory says why its lines aren't shown.
