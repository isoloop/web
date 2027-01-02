// The input viewer (M9 A5a, decisions 3 and 11): the file's lines in the
// virtualised list (ViewerList.tsx), asked of the engine with `request` on
// `results.page` as you scroll. The scroll range follows the file's bytes
// and is set once per file, so an offset in the part already parsed shows
// the same line however far the parse goes on, and the viewer never moves
// the scroll offset (lines.ts, decision 86). Each file gets a new viewport,
// at its top (decision 87). During a parse the engine answers between its
// 10 ms slices (decision 26), so scrolling waits on no parse.
import type { Progress } from 'editor-contracts';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { follow, isDone, NO_LINES, roomOf, topLine, type Lines } from './lines.ts';
import { createPages, hearDown, type RequestPage } from './pages.ts';
import { beforeFile, ViewerList } from './ViewerList.tsx';

export type InputViewerProps = {
  /** The engine's newest `parse.progress`, or `undefined` before it has one. */
  progress: Progress | undefined;
  request: RequestPage;
};

export function InputViewer({ progress, request }: InputViewerProps) {
  const [, redraw] = useState(0);
  const pages = useMemo(
    () => createPages({ of: 'input', request, onChange: () => redraw((n) => n + 1) }),
    [request],
  );
  useEffect(() => () => pages.stop(), [pages]);
  const [lines, setLines] = useState<Lines>(NO_LINES);
  const seen = useRef<Lines>(NO_LINES);
  useEffect(() => {
    hearDown(pages, progress);
    const next = follow(seen.current, progress);
    if (next.drop) pages.reset();
    if (next.lines !== seen.current) {
      seen.current = next.lines;
      setLines(next.lines);
    }
  }, [progress, pages]);
  // How far down the range the parsed lines reach, for the E2E.
  const parsedBytes = lines.marks.at(-1)?.bytes ?? 0;
  const parsedPx = lines.size ? Math.floor((roomOf(lines) * parsedBytes) / lines.size) : 0;
  return (
    <ViewerList
      of="input"
      title="Input"
      label="Input lines"
      listKey={lines.id}
      status={
        lines.id === undefined
          ? beforeFile(progress, 'No file yet')
          : `${lines.count.toLocaleString('en')} lines`
      }
      total={lines.count}
      heightPx={lines.heightPx ?? 0}
      done={isDone(lines)}
      down={progress?.blocked === 'engine_down'}
      topLine={(scrollTop) => topLine(lines, scrollTop)}
      pages={pages}
      ready={lines.id === seen.current.id}
      data={{ 'data-file': lines.id, 'data-parsed-px': parsedPx }}
    />
  );
}
