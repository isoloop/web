// The input viewer (M9 A5a, decisions 3 and 11): the file's lines in a
// virtualised list that renders only the rows in view and a few around them,
// and asks the engine for their pages with `request` on `results.page` as
// you scroll. The same on the main thread and in an isolate: it reads only
// `scrollTop`, from the `scroll` event, and measures nothing (geometry.ts).
// During a parse the list grows as `parse.progress` counts lines, and the
// engine answers between its 10 ms slices (decision 26), so scrolling waits
// on no parse.
import type { Progress } from 'editor-contracts';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { viewAt } from './geometry.ts';
import { createPages, type RequestPage } from './pages.ts';

export type InputViewerProps = {
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  progress: Progress | undefined;
  request: RequestPage;
};

/**
 * The line count the list shows. A restarted engine publishes an empty
 * progress before its checkpoint's, so an empty one keeps the last count and
 * the view stays where it was.
 */
function useLineCount(progress: Progress | undefined, onDrop: () => void): number {
  const [count, setCount] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (!progress) return;
    const lines = progress.lines;
    // Fewer lines than before: an engine that restarted, or another file.
    // The pages may be another file's, so they're asked for again.
    if (lines < last.current) onDrop();
    last.current = lines;
    const empty = lines === 0 && progress.bytes === 0;
    if (!empty) setCount(lines);
  }, [progress]);
  return count;
}

export function InputViewer({ progress, request }: InputViewerProps) {
  const [, redraw] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const pages = useMemo(
    () => createPages({ of: 'input', request, onChange: () => redraw((n) => n + 1) }),
    [request],
  );
  useEffect(() => () => pages.stop(), [pages]);
  const total = useLineCount(progress, () => pages.reset());
  const view = viewAt(scrollTop, total);
  useEffect(() => pages.show(view.first, view.end, total), [pages, view.first, view.end, total]);

  const rows = [];
  for (let i = view.first; i < view.end; i += 1) {
    const line = pages.line(i);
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
      data-total={total}
      data-first={view.first}
      data-page-replies={reads.replies}
      data-page-failed={reads.failed}
      data-page-max-bytes={reads.maxBytes}
      data-page-max-count={reads.maxCount}
    >
      <div class="viewer-head">
        <h3>Input</h3>
        <span data-lines>
          {total === 0 ? 'No file yet' : `${total.toLocaleString('en')} lines`}
        </span>
      </div>
      <div
        class="viewer-port"
        tabIndex={0}
        role="region"
        aria-label="Input lines"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <div style={{ height: `${view.heightPx}px` }} />
        <div class="viewer-rows" style={{ top: `${view.topPx}px` }}>
          {rows}
        </div>
      </div>
    </section>
  );
}
