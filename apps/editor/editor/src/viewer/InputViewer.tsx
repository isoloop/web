// The input viewer (M9 A5a, decisions 3 and 11): the file's lines in a
// virtualised list that renders only the rows in view and a few around them,
// and asks the engine for their pages with `request` on `results.page` as
// you scroll. The same on the main thread and in an isolate: it reads only
// `scrollTop`, from the `scroll` event, and measures nothing (geometry.ts).
// Past the height cap it holds the line at its top while the file grows
// (scroll.ts), and moves the scroll offset with `scrollPort`, which each
// entry supplies, since an isolate can't set `scrollTop`.
// During a parse the list grows as `parse.progress` counts lines, and the
// engine answers between its 10 ms slices (decision 26), so scrolling waits
// on no parse. Which file the pages are of comes from the progress's `id`
// (lines.ts, decision 85).
import type { Progress } from 'editor-contracts';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { follow, NO_LINES, type Lines } from './lines.ts';
import { viewFrom } from './geometry.ts';
import { createPages, type RequestPage } from './pages.ts';
import { correction, rebase, scrolled, START, type Scroll } from './scroll.ts';

/** Where to scroll the viewport to, and how. */
export interface ScrollAsk {
  /** The scrolling element. */
  port: HTMLElement;
  /** A 1 px element placed at `top`, at the current horizontal offset. */
  mark: HTMLElement;
  /** The scroll offset wanted. */
  top: number;
  /** The scroll offset now. */
  from: number;
}

/** Scrolls the viewport: `scrollTop` on the main thread, the host's `scrollIntoView` on the mark in an isolate. */
export type ScrollPort = (ask: ScrollAsk) => void;

export type InputViewerProps = {
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  progress: Progress | undefined;
  request: RequestPage;
  scrollPort: ScrollPort;
};

export function InputViewer({ progress, request, scrollPort }: InputViewerProps) {
  const [, redraw] = useState(0);
  const [scroll, setScroll] = useState<Scroll>(START);
  const port = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const pages = useMemo(
    () => createPages({ of: 'input', request, onChange: () => redraw((n) => n + 1) }),
    [request],
  );
  useEffect(() => () => pages.stop(), [pages]);
  const [lines, setLines] = useState<Lines>(NO_LINES);
  const seen = useRef<Lines>(NO_LINES);
  useEffect(() => {
    const next = follow(seen.current, progress);
    if (next.drop) {
      pages.reset();
      setScroll((s) => rebase(s, next.lines.count));
    }
    if (next.lines !== seen.current) {
      seen.current = next.lines;
      setLines(next.lines);
    }
  }, [progress, pages]);
  const total = lines.count;
  const totalNow = useRef(0);
  totalNow.current = total;
  const view = viewFrom(scroll.virtual, scroll.top, total);
  // The page's offset for the line at the top, when the total moved it.
  const want = correction(scroll, total);
  useEffect(() => {
    if (want === undefined || !port.current || !mark.current) return;
    setScroll((s) => ({ ...s, pending: want }));
    scrollPort({ port: port.current, mark: mark.current, top: want, from: scroll.top });
  }, [want]);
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
      data-file={lines.id}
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
          {lines.id === undefined ? 'No file yet' : `${total.toLocaleString('en')} lines`}
        </span>
        {pages.unanswered && (
          <span data-unanswered>The engine isn't answering; lines will show when it does.</span>
        )}
      </div>
      <div
        class="viewer-port"
        tabIndex={0}
        role="region"
        aria-label="Input lines"
        ref={port}
        onScroll={(e) => {
          const { scrollTop, scrollLeft } = e.currentTarget;
          setScroll((s) => scrolled(s, scrollTop, scrollLeft, totalNow.current));
        }}
      >
        <div
          class="viewer-mark"
          ref={mark}
          style={{ top: `${want ?? scroll.top}px`, left: `${scroll.left}px` }}
        />
        <div style={{ height: `${view.heightPx}px` }} />
        <div class="viewer-rows" style={{ top: `${view.topPx}px` }}>
          {rows}
        </div>
      </div>
    </section>
  );
}
