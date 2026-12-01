---
'markets': patch
---

The Isoloop builds no longer lose trades when the replay catches up after its worker was held up. A catch-up sends every overdue tick at once, and past 1,000 publishes waiting for the bus's answer the bus client rejected the rest, which the dashboard dropped without a word. Publishes from an isolate now wait in order once 500 are unanswered (web#366).
