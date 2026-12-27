---
'editor': patch
---

In the Isoloop build, an editor that crashes and restarts shows the query the output follows in its query box again. Before, the box came back empty while the output was still filtered, so there was nothing to clear. The output doesn't start again because of the restart, and what you type before the query is back stays. Text that was never published, such as a query with a mistake in it, is lost with the crash.
