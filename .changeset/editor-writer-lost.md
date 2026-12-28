---
'editor': patch
---

With the engine on the main thread (`?engine=main` and the Native build), a writer worker keeps the output. If that worker was lost after the parse, output lines not yet loaded stayed blank with no message. Now, when such lines are next asked for, the editor says the parse stopped on an error, the input lines still load, and opening the file again starts over. If the worker had ended with no error event, the input lines stopped loading too and the next file stayed at 0%; both now work. In a browser without Web Locks, an end with no error event still isn't noticed.
