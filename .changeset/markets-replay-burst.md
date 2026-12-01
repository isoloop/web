---
'markets': patch
---

The Isoloop builds no longer lose trades when the replay catches up after its worker was held up. A catch-up sends every overdue tick at once. Past 1,000 publishes waiting for the bus's answer, the bus client rejects the rest with `bus_unavailable`, and the dashboard dropped those records. Publishes from an isolate now wait in order once 500 are unanswered (web#366). Other rejected publishes are still dropped, as before.
