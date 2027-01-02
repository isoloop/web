---
'editor': patch
---

With the editor on the main thread, the query box no longer publishes half-composed text when you pause while composing with an input method (IME). The query goes out once the composition ends and typing pauses. With the editor in an isolate it still can: an isolate isn't told when a composition starts or ends.
