---
'editor': patch
---

The editor shows the query's output below the file, in a list like the file's, with a summary of the counts so far and a list of the first 100 lines that aren't records. Past 200,000 output lines, the rest of the scrollbar follows the file's bytes instead of the output's lines, and End reaches the last line once the output is complete. A new query starts the output at its top. Output over the 60 MiB kept in memory shows a message in place of its lines.
