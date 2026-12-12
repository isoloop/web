// The output viewer (M9 A5b): the current plan's output in the virtualised
// list the input viewer uses (ViewerList.tsx), asked of the engine with
// `request` on `results.page` as you scroll. Its scroll range is half lines,
// half bytes (output-lines.ts, decision 88). A new file or a new plan starts
// the output again, in a new viewport at its top (decisions 87 and 88).
// Above the memory cap the engine says its output can't be paged, and the
// viewer says so in place of the lines (decision 79).
import type { Progress } from 'editor-contracts';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  followOutput,
  NO_OUTPUT,
  outputHeight,
  outputTopLine,
  type OutputLines,
} from './output-lines.ts';
import { createPages, type RequestPage } from './pages.ts';
import { ViewerList } from './ViewerList.tsx';

/** What the viewer says when the output is over the memory cap (decision 79). */
export const OVER_MEMORY_CAP_TEXT =
  'This output is over the 60 MiB the editor keeps in memory, so its lines aren’t shown. The summary still counts the whole file.';

/** The output's heading over the cap, in place of its line count. */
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
    const next = followOutput(seen.current, progress);
    if (next.drop) pages.reset();
    // An aggregate's lines change in place while its output is made, and
    // output over the memory cap is dropped: the lines in view are asked
    // again then, so the counts are the final ones, or the page says why
    // there are none.
    else if (next.refresh) pages.refresh();
    // No lines may mean output dropped over the memory cap, as for an editor
    // that restarts after it was: ask one page, so the reply says why.
    if ((next.drop || next.refresh) && next.output.count === 0) pages.probe();
    if (next.output !== seen.current) {
      seen.current = next.output;
      setOutput(next.output);
    }
  }, [progress, pages]);
  const listKey = keyOf(output);
  const unavailable = pages.unavailable;
  return (
    <ViewerList
      of="output"
      title="Output"
      label="Output lines"
      listKey={listKey}
      status={
        output.id === undefined
          ? 'No output yet'
          : unavailable
            ? NOT_SHOWN_TEXT
            : `${output.count.toLocaleString('en')} lines`
      }
      total={unavailable ? 0 : output.count}
      heightPx={unavailable ? 0 : outputHeight(output)}
      done={output.done}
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
