---
'editor': patch
---

The editor has a metrics strip in every build: frame rate, longest frame gap, input latency, and the parse's time, bytes parsed and bytes parsed again after a restart. The status bar's "Build:" links to the other two builds. In the Isoloop build, `?read=topic` has the editor read its stats with `useTopic` in place of `useWatch`, and the summary counts the stats updates it showed for the open file. The native tab titles now say "Native" and "Native + worker".
