// The input viewer (M9 A5a, decisions 3 and 11): the file's lines in a
// virtualised list that renders only the rows in view and a few around them,
// and asks the engine for their pages with `request` on `results.page` as
// you scroll. The same on the main thread and in an isolate: it reads only
// `scrollTop`, from the `scroll` event, and measures nothing (geometry.ts).
// The scroll range follows the file's bytes and is set once per file, so an
// offset in the part already parsed shows the same line however far the
// parse goes on, and the viewer
// never moves the scroll offset (lines.ts, decision 86). Each file gets a new
// viewport, at its top (decision 87). During a parse the engine answers
// between its 10 ms slices (decision 26), so scrolling waits on no parse.
import type { Progress } from 'editor-contracts';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { viewAt } from './geometry.ts';
import { follow, isDone, NO_LINES, roomOf, topLine, type Lines } from './lines.ts';
import { createPages, type RequestPage } from './pages.ts';
import { START, type Scroll } from './scroll.ts';

// A row's width in characters of the monospace font: the number's column
// (8ch and 1ch of padding, viewer-css.ts), the text with a tab as 8, and
// the "(cut)" mark. A floor for the content's width, not a measurement.
const NUM_CH = 9;
const CUT_CH = 6;
function widthOf(text: string, cut: boolean | undefined): number {
  let tabs = 0;
  for (let i = text.indexOf('\t'); i !== -1; i = text.indexOf('\t', i + 1)) tabs += 1;
  return NUM_CH + text.length + tabs * 7 + (cut ? CUT_CH : 0);
}

export type InputViewerProps = {
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  progress: Progress | undefined;
  request: RequestPage;
};

export function InputViewer({ progress, request }: InputViewerProps) {
  const [, redraw] = useState(0);
  const [scroll, setScroll] = useState<Scroll>(START);
  const pages = useMemo(
    () => createPages({ of: 'input', request, onChange: () => redraw((n) => n + 1) }),
    [request],
  );
  useEffect(() => () => pages.stop(), [pages]);
  const [lines, setLines] = useState<Lines>(NO_LINES);
  const seen = useRef<Lines>(NO_LINES);
  // The widest line seen in this file, in characters (`widthOf`).
  const widest = useRef(0);
  useEffect(() => {
    const next = follow(seen.current, progress);
    if (next.drop) {
      pages.reset();
      widest.current = 0;
      setScroll(START);
    }
    if (next.lines !== seen.current) {
      seen.current = next.lines;
      setLines(next.lines);
    }
  }, [progress, pages]);
  const total = lines.count;
  const top = topLine(lines, scroll.top);
  const placed = viewAt(top, scroll.top);
  // Empty rows past the lines parsed so far only while the parse runs.
  const view = isDone(lines) ? { ...placed, end: Math.min(placed.end, total) } : placed;
  const asked = Math.min(view.end, total);
  // How far down the range the parsed lines reach, for the E2E.
  const parsedBytes = lines.marks.at(-1)?.bytes ?? 0;
  const parsedPx = lines.size ? Math.floor((roomOf(lines) * parsedBytes) / lines.size) : 0;
  useEffect(() => {
    // A new file's pages are asked once its own view is drawn, from its top
    // (decision 87), never for the last file's view.
    if (lines.id !== seen.current.id) return;
    pages.show(view.first, asked, total);
  }, [pages, lines.id, view.first, asked, total]);

  const rows = [];
  for (let i = view.first; i < view.end; i += 1) {
    const line = pages.line(i);
    // Past the lines parsed so far: an empty row, with no number.
    if (i >= total) {
      rows.push(<div class="viewer-row" key={i} data-unparsed="" />);
      continue;
    }
    if (line) widest.current = Math.max(widest.current, widthOf(line.text, line.cut));
    rows.push(
      <div class="viewer-row" key={i} data-line={i + 1} data-pending={line ? undefined : ''}>
        <span class="viewer-num">{i + 1}</span>
        <span class="viewer-text">{line?.text ?? ''}</span>
        {line?.cut && <span class="viewer-cut">(cut)</span>}
      </div>,
    );
  }
  const { reads } = pages;
  return (
    <section
      class="viewer"
      data-viewer="input"
      data-file={lines.id}
      data-total={total}
      data-first={view.first}
      data-top-line={view.shown + 1}
      data-scroll-top={scroll.top}
      data-height={lines.heightPx ?? 0}
      data-parsed-px={parsedPx}
      data-page-replies={reads.replies}
      data-page-failed={reads.failed}
      data-page-max-bytes={reads.maxBytes}
      data-page-max-count={reads.maxCount}
    >
      <div class="viewer-head">
        <h3>Input</h3>
        <span data-lines>
          {lines.id === undefined ? 'No file yet' : `${total.toLocaleString('en')} lines`}
        </span>
        {pages.unanswered && (
          <span data-unanswered>The engine isn't answering; lines will show when it does.</span>
        )}
      </div>
      <div
        class="viewer-port"
        key={lines.id ?? ''}
        tabIndex={0}
        role="region"
        aria-label="Input lines"
        onScroll={(e) => {
          const { scrollTop, scrollLeft } = e.currentTarget;
          setScroll({ top: scrollTop, left: scrollLeft });
        }}
      >
        <div
          class="viewer-content"
          style={{ height: `${lines.heightPx ?? 0}px`, minWidth: `${widest.current}ch` }}
        >
          <div class="viewer-rows" style={{ top: `${view.topPx}px` }}>
            {rows}
          </div>
        </div>
      </div>
    </section>
  );
}
