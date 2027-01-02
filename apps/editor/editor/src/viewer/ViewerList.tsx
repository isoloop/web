// The virtualised list the input and the output viewers share (decisions 3
// and 11): it renders only the rows in view and a few around them, and asks
// for their pages as you scroll. The same on the main thread and in an
// isolate: it reads only `scrollTop`, from the `scroll` event, and measures
// nothing (geometry.ts). Which line an offset shows is the caller's
// (lines.ts for the input, output-lines.ts for the output); the list never
// moves the scroll offset. Each list key (a file, or a file and a plan) gets
// a new scrolling element, at its top (decision 87).
import type { Progress } from 'editor-contracts';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { viewAt } from './geometry.ts';
import type { Pages } from './pages.ts';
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

/**
 * What a viewer says next to its title before a record has named a file:
 * `text`, or nothing once the engine went down for good before any file was
 * open. No record names a file opened after that, so `text` would be wrong,
 * and the editor's own message says to reload (isoloop/web#582).
 */
export const beforeFile = (progress: Progress | undefined, text: string): string =>
  progress?.blocked === 'engine_down' && progress.id === undefined ? '' : text;

export type ViewerListProps = {
  /** `data-viewer` on the list's element: which list it is. */
  of: 'input' | 'output';
  title: string;
  /** The scrolling element's accessible name. */
  label: string;
  /** What the list is of, or undefined before there is anything; a new key starts at the top. */
  listKey: string | undefined;
  /** Next to the title: the line count, or why there is none; empty for nothing. */
  status: string;
  /** Lines there are so far. */
  total: number;
  /** The scroll range's height in pixels. */
  heightPx: number;
  /** No more lines will come: rows past `total` aren't drawn. */
  done: boolean;
  /**
   * The lines aren't shown, so none are asked for: a request that failed
   * before that says nothing of lines to come.
   */
  hidden?: boolean;
  /** The newest record says the engine is down for good: it won't answer. */
  down: boolean;
  /** The line at the viewport's top for a scroll offset, fractional. */
  topLine: (scrollTop: number) => number;
  pages: Pages;
  /** The list's state matches `listKey`, so its pages may be asked for. */
  ready: boolean;
  /** More `data-*` attributes for the list's element, for the E2E. */
  data?: Record<`data-${string}`, string | number | undefined>;
  /** Shown under the head, as a status message. */
  notice?: ComponentChildren;
};

export function ViewerList(props: ViewerListProps) {
  const { of, title, label, listKey, status, total, heightPx, done, topLine, pages, ready } = props;
  const [scrolled, setScrolled] = useState<Scroll & { key: string | undefined }>({
    ...START,
    key: listKey,
  });
  // A new list starts at its top: its scrolling element is new.
  const scroll = scrolled.key === listKey ? scrolled : START;
  // The widest line seen in this list, in characters (`widthOf`).
  const widest = useRef({ key: listKey, ch: 0 });
  if (widest.current.key !== listKey) widest.current = { key: listKey, ch: 0 };

  const top = topLine(scroll.top);
  const placed = viewAt(top, scroll.top);
  // Empty rows past the lines made so far only while more can come.
  const view = done ? { ...placed, end: Math.min(placed.end, total) } : placed;
  const asked = Math.min(view.end, total);
  useEffect(() => {
    // A new list's pages are asked once its own view is drawn, from its top
    // (decision 87), never for the last list's view.
    if (!ready) return;
    pages.show(view.first, asked, total);
  }, [pages, ready, listKey, view.first, asked, total]);

  const rows = [];
  for (let i = view.first; i < view.end; i += 1) {
    const line = pages.line(i);
    // Past the lines made so far: an empty row, with no number.
    if (i >= total) {
      rows.push(<div class="viewer-row" key={i} data-unparsed="" />);
      continue;
    }
    if (line) widest.current.ch = Math.max(widest.current.ch, widthOf(line.text, line.cut));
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
    <div
      class="viewer"
      data-viewer={of}
      data-total={total}
      data-first={view.first}
      data-top-line={view.shown + 1}
      data-scroll-top={scroll.top}
      data-height={heightPx}
      data-page-replies={reads.replies}
      data-page-failed={reads.failed}
      data-page-max-bytes={reads.maxBytes}
      data-page-max-count={reads.maxCount}
      {...props.data}
    >
      <div class="viewer-head">
        <h3>{title}</h3>
        <span data-lines>{status}</span>
        {pages.unanswered && !props.hidden && !props.down && (
          <span data-unanswered>The engine isn’t answering; lines will show when it does.</span>
        )}
      </div>
      {props.notice}
      <div
        class="viewer-port"
        key={listKey ?? ''}
        tabIndex={0}
        role="region"
        aria-label={label}
        onScroll={(e) => {
          const { scrollTop, scrollLeft } = e.currentTarget;
          setScrolled({ top: scrollTop, left: scrollLeft, key: listKey });
        }}
      >
        <div
          class="viewer-content"
          style={{ height: `${heightPx}px`, minWidth: `${widest.current.ch}ch` }}
        >
          <div class="viewer-rows" style={{ top: `${view.topPx}px` }}>
            {rows}
          </div>
        </div>
      </div>
    </div>
  );
}
