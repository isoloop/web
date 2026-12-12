---
'editor': patch
---

The editor has a query box between the file and the output. The query is checked as you type, and a mistake shows under the box with the part it's about underlined. A valid query runs once you stop typing for 400 ms, and the output starts again at its top. An invalid query, or one that means the same as the last one the box sent, leaves the output as it is.
