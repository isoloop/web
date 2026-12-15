// The query box's styles. An isolate adds them with `ctx.styles` and the
// main-thread entry adopts them into the document, as the viewer's are: the
// app's CSP has no 'unsafe-inline'.
export const QUERY_CSS = `
.query { margin-block: var(--ui-space-3, 12px); }
.query label { display: flex; gap: var(--ui-space-2, 8px); align-items: baseline; }
.query input {
  flex: 1;
  padding: 2px 6px;
  border: 1px solid var(--ui-border, currentColor);
  border-radius: 4px;
  background: var(--ui-surface, transparent);
  color: var(--ui-text, inherit);
  font-family: var(--ui-font-mono, ui-monospace, monospace);
  font-size: 13px;
}
.query input[aria-invalid='true'] { outline: 1px solid var(--ui-bad, #b00020); }
.query-error { margin-block: var(--ui-space-1, 4px) 0; font-size: var(--ui-text-s, 0.875rem); overflow-wrap: anywhere; }
.query-text { white-space: pre-wrap; }
.query-mark { text-decoration: underline wavy var(--ui-bad, #b00020); }
.query-mark[data-at-end] { display: inline-block; border-bottom: 2px solid var(--ui-bad, #b00020); text-decoration: none; }
`;
