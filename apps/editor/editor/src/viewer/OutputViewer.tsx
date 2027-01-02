// The output viewer (M9 A5b): the current plan's output in the virtualised
// list the input viewer uses (ViewerList.tsx), asked of the engine with
// `request` on `results.page` as you scroll. Its scroll range is half lines,
// half bytes (output-lines.ts, decision 88). A new file or a new plan starts
// the output again, in a new viewport at its top (decisions 87 and 88).
// Above the memory cap the engine says its output can't be paged, and the
// viewer says so in place of the lines (decision 79). A parse that stops
// before an aggregate has read the whole file leaves no lines to show either,
// nor does an engine that crashes before it sends a whole one's final lines, or
// a bus that goes down for good before it brings them.
import type { Progress } from 'editor-contracts';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  followOutput,
  isLost,
  isPartial,
  NO_OUTPUT,
  outputHeight,
  outputTopLine,
  pagesAfter,
  type OutputLines,
} from './output-lines.ts';
import { createPages, hearDown, type RequestPage } from './pages.ts';
import { beforeFile, ViewerList } from './ViewerList.tsx';

/** What the viewer says when the output is over the memory cap (decision 79). */
export const OVER_MEMORY_CAP_TEXT =
  'This output is over the 60 MiB the editor keeps in memory, so its lines aren’t shown. The summary still counts the whole file.';

/** The output's heading when its lines can't be paged, in place of its line count. */
export const NOT_SHOWN_TEXT = 'Lines not shown';

export type OutputViewerProps = {
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  progress: Progress | undefined;
  request: RequestPage;
};

const keyOf = (output: OutputLines): string | undefined =>
  output.id === undefined ? undefined : `${output.id}/${output.planId ?? ''}`;

export function OutputViewer({ progress, request }: OutputViewerProps) {
  const [, redraw] = useState(0);
  const pages = useMemo(
    () => createPages({ of: 'output', request, onChange: () => redraw((n) => n + 1) }),
    [request],
  );
  useEffect(() => () => pages.stop(), [pages]);
  const [output, setOutput] = useState<OutputLines>(NO_OUTPUT);
  const seen = useRef<OutputLines>(NO_OUTPUT);
  useEffect(() => {
    hearDown(pages, progress);
    const next = followOutput(seen.current, progress);
    // An aggregate's lines change in place while its output is made, and
    // output over the memory cap is dropped: the lines in view are asked
    // again then, so the counts are the final ones, or the page says why
    // there are none (pagesAfter). A plain query's are asked again once it's
    // whole, and stay until they come: a stop ends that asking, since they
    // may never come. A stop asks one page to learn why there are no lines.
    // A record of a running parse also ends an aggregate's code when the stop
    // itself wasn't seen: only the newest record comes.
    const after = pagesAfter(next);
    if (after.pages === 'reset') pages.reset();
    if (after.pages === 'refresh') pages.refresh();
    if (after.pages === 'renew') pages.renew();
    if (next.turned === 'stopped') pages.hold();
    if (
      next.turned === 'resumed' ||
      (!next.output.stopped && pages.unavailable === 'incomplete_aggregate')
    )
      pages.resume();
    if (after.probe) pages.probe();
    if (next.output !== seen.current) {
      seen.current = next.output;
      setOutput(next.output);
    }
  }, [progress, pages]);
  const listKey = keyOf(output);
  // A reply's code, or what the records say by themselves: a partial count
  // goes even when the engine has no code for it, and so does a whole count
  // whose final lines never came.
  const unavailable =
    pages.unavailable ??
    (isPartial(output) || isLost(output, pages) ? 'incomplete_aggregate' : undefined);
  return (
    <ViewerList
      of="output"
      title="Output"
      label="Output lines"
      listKey={listKey}
      status={
        output.id === undefined
          ? beforeFile(progress, 'No output yet')
          : unavailable
            ? NOT_SHOWN_TEXT
            : `${output.count.toLocaleString('en')} lines`
      }
      total={unavailable ? 0 : output.count}
      heightPx={unavailable ? 0 : outputHeight(output)}
      done={output.done || unavailable !== undefined}
      hidden={unavailable !== undefined}
      down={progress?.blocked === 'engine_down'}
      topLine={(scrollTop) => outputTopLine(output, scrollTop)}
      pages={pages}
      ready={listKey === keyOf(seen.current)}
      data={{
        'data-file': output.id,
        'data-plan': output.planId,
        'data-done': output.done ? '' : undefined,
        'data-unavailable': unavailable,
      }}
      notice={
        unavailable === 'over_memory_cap' && (
          <p class="viewer-notice" data-notice="over_memory_cap">
            {OVER_MEMORY_CAP_TEXT}
          </p>
        )
      }
    />
  );
}
