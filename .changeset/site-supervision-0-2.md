---
'site': patch
---

The restart and balancer copy for 0.2: time the page's own main thread was late isn't held against a worker, the minute of healthy running is `healthyAfterMs`, and the balancer shows a new, unmeasured isolate as measuring.
