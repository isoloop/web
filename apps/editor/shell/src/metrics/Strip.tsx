// The metrics strip (decision 94), the same code on the main thread in every
// build: the frame rate, the longest frame gap and the input latency, then,
// from the parse's progress, its time, its bytes and the bytes parsed again
// after a restart. Each figure also carries its raw value on `data-value`,
// for the specs and the bench runner (decision 99). On the isolate editor it
// says how the editor reads `parse.stats` (`?read=`).
import type { Progress } from 'editor-contracts';
import type { StatsReader } from 'editor-contracts/values';
import { useEffect, useRef, useState } from 'react';
import { mainThread, type MainThread } from './measure.ts';
import { clockMs, fileProgress, haltClock, nextClock, type ParseClock } from './parse-clock.ts';
import { STRIP_TEXT } from './strip-text.ts';

/** How often the strip reads its figures again. */
const EVERY_MS = 500;

export type StripProps = {
  /** The engine's newest progress. */
  progress: Progress | undefined;
  /** The open file's size, where the progress doesn't carry it. */
  openSize?: number | undefined;
  /** How the isolate editor reads `parse.stats`, when the editor is an isolate. */
  read?: StatsReader | undefined;
  /** The page says the engine stopped for good (or didn't start): the parse time holds. */
  engineStopped?: boolean;
};

type Figure = {
  key: string;
  label: string;
  value: string;
  raw: number | undefined;
  title?: string;
  /** The file size "Parsed" is out of. */
  size?: number | undefined;
};

export function Strip({ progress: newest, openSize, read, engineStopped = false }: StripProps) {
  const [now, setNow] = useState<{ at: number; main: MainThread }>(() => ({
    at: performance.now(),
    main: mainThread()(),
  }));
  useEffect(() => {
    const measure = mainThread();
    const id = setInterval(() => setNow({ at: performance.now(), main: measure() }), EVERY_MS);
    return () => clearInterval(id);
  }, []);
  // The clock hears each progress record after the render that shows it, and
  // sets no state, so a record costs the page no render of its own; the
  // strip shows the clock from its next render.
  const clock = useRef<ParseClock>(undefined);
  const stopped = useRef(engineStopped);
  stopped.current = engineStopped;
  useEffect(() => {
    clock.current = nextClock(clock.current, newest, performance.now(), stopped.current);
  }, [newest]);
  // After the progress effect, so a record and the stop in one render hold at that record.
  useEffect(() => {
    if (engineStopped) clock.current = haltClock(clock.current);
  }, [engineStopped]);
  // The newest record that names a file, so a restarted engine's first record doesn't blank the figures.
  const withFile = useRef<Progress>(undefined);
  withFile.current = fileProgress(withFile.current, newest);
  const progress = withFile.current;
  const { main, at } = now;
  const parseMs = clockMs(clock.current, Math.max(at, clock.current?.last ?? at));
  const open = progress?.id !== undefined;
  const size = open ? (progress.size ?? openSize) : undefined;
  const figures: Figure[] = [
    {
      key: 'fps',
      label: STRIP_TEXT.fps.label,
      value: STRIP_TEXT.fps.value(main.fps),
      raw: main.fps,
    },
    {
      key: 'frame-gap',
      label: STRIP_TEXT.frameGap.label,
      title: STRIP_TEXT.frameGap.title,
      value: STRIP_TEXT.frameGap.value(main.frameGapMs),
      raw: main.frameGapMs,
    },
    {
      key: 'input',
      label: STRIP_TEXT.input.label,
      title: STRIP_TEXT.input.title,
      value: STRIP_TEXT.input.value(main.inputMedianMs),
      raw: main.inputMedianMs ?? undefined,
    },
    {
      key: 'parse-time',
      label: STRIP_TEXT.parseTime.label,
      title: STRIP_TEXT.parseTime.title,
      value: STRIP_TEXT.parseTime.value(parseMs),
      raw: parseMs,
    },
    {
      key: 'parsed',
      label: STRIP_TEXT.parsed.label,
      value: STRIP_TEXT.parsed.value(open ? progress.bytes : undefined, size),
      raw: open ? progress.bytes : undefined,
      size,
    },
    {
      key: 'parsed-again',
      label: STRIP_TEXT.parsedAgain.label,
      value: STRIP_TEXT.parsedAgain.value(open ? progress.reparsedBytes : undefined),
      raw: open ? progress.reparsedBytes : undefined,
    },
  ];
  return (
    <aside className="metrics-strip" aria-label={STRIP_TEXT.label}>
      <dl>
        {figures.map((f) => (
          <div
            key={f.key}
            data-metric={f.key}
            data-value={f.raw}
            data-size={f.size}
            title={f.title}
          >
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
      {read && <p data-read={read}>{STRIP_TEXT.read(read)}</p>}
    </aside>
  );
}
