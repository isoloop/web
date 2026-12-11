// The viewer's styles, as one stylesheet. An isolate adds it with
// `ctx.styles` and the main-thread entry adopts it into the document: the
// app's CSP has no 'unsafe-inline', and both are adopted `CSSStyleSheet`s.
// Rows are absolutely placed in a block the component moves (`style.top`,
// which the page sets through the element's style object, so CSP allows it),
// inside content of the scroll range's height that clips them, so the rows
// never make the range taller.
// The heights are geometry.ts's. The horizontal scrollbar is always there,
// and the content is as wide as the widest line seen in the file, so rows
// waiting for their text neither add nor remove a scrollbar, which would
// change the vertical one's scale mid-drag, nor narrow the content under
// `scrollLeft`.
import { ROW_PX, VIEW_PX } from './geometry.ts';

export const VIEWER_CSS = `
.viewer { margin-block: var(--ui-space-3, 12px); }
.viewer-head { display: flex; gap: var(--ui-space-3, 12px); align-items: baseline; }
.viewer-head h3 { margin: 0; font-size: var(--ui-text-m, 1rem); }
.viewer-head [data-lines],
.viewer-head [data-unanswered] { color: var(--ui-text-muted, inherit); font-size: var(--ui-text-s, 0.875rem); }
.viewer-port {
  position: relative;
  height: ${VIEW_PX}px;
  overflow-x: scroll;
  overflow-y: auto;
  border: 1px solid var(--ui-border, currentColor);
  font-family: var(--ui-font-mono, ui-monospace, monospace);
  font-size: 13px;
  line-height: ${ROW_PX}px;
  contain: strict;
}
.viewer-content { position: relative; overflow-y: clip; }
.viewer-rows { position: absolute; left: 0; min-width: 100%; }
.viewer-row { display: flex; height: ${ROW_PX}px; white-space: pre; }
.viewer-num {
  flex: none;
  min-width: 8ch;
  padding-inline: 0 1ch;
  text-align: right;
  color: var(--ui-text-muted, inherit);
  user-select: none;
}
.viewer-row[data-pending] .viewer-text { color: var(--ui-text-muted, inherit); }
.viewer-cut { color: var(--ui-text-muted, inherit); padding-inline-start: 1ch; }
`;
