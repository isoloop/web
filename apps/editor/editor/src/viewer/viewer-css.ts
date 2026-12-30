// The viewers' and the panels' styles, as one stylesheet. An isolate adds it with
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
.editor {
  display: grid;
  grid-template-columns: var(--editor-columns, minmax(0, 1fr));
  column-gap: var(--ui-space-3, 12px);
  align-items: start;
  line-height: 20px;
}
.editor > * { grid-column: 1 / -1; }
/* Each viewer takes three of the editor's rows (its head, a notice, its rows),
   so side by side a notice or a longer head in one moves both, and their
   rows start level. */
.editor > .viewer {
  grid-column: auto;
  grid-row: span 3;
  display: grid;
  grid-template-rows: subgrid;
  min-width: 0;
}
.viewer > .viewer-head { grid-row: 1; }
.viewer > .viewer-notice { grid-row: 2; }
.viewer > .viewer-port { grid-row: 3; }
.editor > h2 { margin: var(--ui-space-2, 8px) 0 0; font-size: 14px; color: var(--ui-text-muted, inherit); }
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
  border: 1px solid var(--ui-rule, currentColor);
  border-radius: 4px;
  background: var(--ui-surface, transparent);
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
.viewer-notice { margin-block: var(--ui-space-2, 8px); }
.panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
  gap: var(--ui-space-3, 12px);
  margin-block: var(--ui-space-3, 12px);
}
.panel {
  padding: var(--ui-space-2, 8px) var(--ui-space-3, 12px);
  border: 1px solid var(--ui-rule, currentColor);
  border-radius: 4px;
  background: var(--ui-surface, transparent);
}
.panel h3 { margin: 0 0 var(--ui-space-2, 8px); font-size: var(--ui-text-m, 1rem); }
.panel h4 { margin: var(--ui-space-2, 8px) 0 0; font-size: var(--ui-text-s, 0.875rem); }
.panel ul, .panel ol { margin: 0; padding-inline-start: 1.25rem; }
.panel-counts { border-collapse: collapse; }
.panel-counts th, .panel-counts td { padding: 0; text-align: start; }
.panel-counts th { padding-inline-end: var(--ui-space-3, 12px); font-weight: normal; }
.panel-counts td { font-variant-numeric: tabular-nums; }
.panel-errors { max-height: ${VIEW_PX}px; overflow-y: auto; }
.panel-note { color: var(--ui-text-muted, inherit); font-size: var(--ui-text-s, 0.875rem); }
`;
