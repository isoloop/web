---
'editor': patch
---

With the engine on the main thread (`?engine=main` and the native build), losing the output's writer worker after the parse left the output lines blank with no message. The editor now says the parse stopped on an error, still shows the input lines, and starts over when the file is opened again. If the worker had ended with no error event, the input lines stopped loading and the next file stayed at 0%; that is fixed too.
