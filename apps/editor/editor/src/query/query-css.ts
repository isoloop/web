// The query box's styles. An isolate adds them with `ctx.styles` and the
// main-thread entry adopts them into the document, as the viewer's are: the
// app's CSP has no 'unsafe-inline'.
// The box sits above both viewers and keeps one line for its error, so the
// viewers don't move while you type; a longer error still pushes them. Its
// heights are whole pixels (20 px lines), so the viewers' 20 px rows below it
// stay on whole pixels too.
export const QUERY_CSS = `
.query {
  margin-block: var(--ui-space-3, 12px);
  /* The field (20 px, 2 px padding, 1 px border each side), then the error's first line. */
  min-height: calc(26px + var(--ui-space-1, 4px) + 20px);
  line-height: 20px;
}
.query label { line-height: 20px; display: flex; gap: var(--ui-space-2, 8px); align-items: baseline; }
.query input {
  flex: 1;
  padding: 2px 6px;
  border: 1px solid var(--ui-border, currentColor);
  border-radius: 4px;
  background: var(--ui-surface, transparent);
  color: var(--ui-text, inherit);
  font-family: var(--ui-font-mono, ui-monospace, monospace);
  font-size: 13px;
  line-height: 20px;
}
.query input[aria-invalid='true'] { outline: 1px solid var(--ui-bad, #b00020); }
.query-error { margin-block: var(--ui-space-1, 4px) 0; line-height: 20px; font-size: var(--ui-text-s, 0.875rem); overflow-wrap: anywhere; }
/* break-spaces: a space at a wrap takes its own room, so a marked one doesn't hang past the line. */
.query-text { white-space: break-spaces; }
.query-mark { text-decoration: underline wavy var(--ui-bad, #b00020); }
.query-mark[data-at-end] { display: inline-block; border-bottom: 2px solid var(--ui-bad, #b00020); text-decoration: none; }
`;
