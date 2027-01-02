// The shell's page (decision 1), laid out as the plant and markets dashboards
// are: the header with the build switch, the layout switch and the block and
// crash controls (src/Controls.tsx), the metrics strip (src/metrics/Strip.tsx), the file
// controls, the editor's surface and the status bar, in all three builds
// (decision 8). The header's "Build" switch names the three builds: the
// current one as text, the other two as links (decisions 96 and 99). The
// status bar's "Build:" names the current one only.
import type { Progress } from 'editor-contracts';
import type { StatsReader } from 'editor-contracts/values';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { BusDown } from './bus-down.ts';
import type { Degraded, Durability } from './durability.ts';
import { Strip } from './metrics/Strip.tsx';
import { mfChannel } from './mf-channel.ts';
import { PAGE_ID } from './page-id.ts';
import { PARTS, type RemoteName } from './remotes.ts';

/** Where a part runs: on the main thread, as an isolate, or in a worker of the page's own (native + worker). */
export type Where = 'main' | 'isolate' | 'worker';

const WHERE: Readonly<Record<Where, string>> = {
  main: 'main thread',
  isolate: 'isolate',
  worker: 'worker',
};

/** The three builds (decision 8). */
export type Build = 'isoloop' | 'native' | 'native-workers';

/** The builds in the order the header's build switch names them. */
export const BUILDS: readonly Build[] = ['isoloop', 'native', 'native-workers'];

/** Each build's name, as the build switch and the status bar say it. */
export const BUILD_NAMES: Readonly<Record<Build, string>> = {
  isoloop: 'Isoloop',
  native: 'Native',
  'native-workers': 'Native + worker',
};

/** Each build's folder, from the Isoloop build's (vite.config.ts). */
const BUILD_DIRS: Readonly<Record<Build, string>> = {
  isoloop: '',
  native: 'native/',
  'native-workers': 'native-workers/',
};

/**
 * The link from one build's page to another's: relative, to the other
 * build's folder, with none of the page's parameters, since the native builds
 * read none (decision 99).
 */
export const buildHref = (from: Build, to: Build): string =>
  `${from === 'isoloop' ? './' : '../'}${BUILD_DIRS[to]}`;

/** Why each part that failed to start, or stopped after it had, did, by part. */
export type Failures = Readonly<Partial<Record<RemoteName, string>>>;

export type ShellProps = {
  build: Build;
  /** Where each part runs. */
  where: Readonly<Record<RemoteName, Where>>;
  /** The engine's newest progress: `parse.progress` in the Isoloop build, the page's store in the native ones. */
  useProgress: () => Progress | undefined;
  /** Starts the parts, the editor into its surface, once it's in the page; returns the function that stops them. */
  onSurface: (surface: HTMLElement) => () => void;
  /** Why each remote that failed to start didn't. */
  failures: Failures;
  /** The file controls (src/OpenFiles.tsx). */
  files?: ReactNode;
  /** The block and crash controls (src/Controls.tsx). */
  controls?: ReactNode;
  /** How often the engine was restarted after a crash, in the builds that restart it. */
  restarts?: number;
  /** The size of the file open now, for the share parsed. */
  openSize?: number | undefined;
  /** The id of the file open now, whose figures the metrics strip shows. */
  openId?: string | undefined;
  /** Why the bus keeps its persistent topics in memory, listened to since the kernel was made. The native builds have no bus. */
  durability?: Durability;
  /** Whether the bus is down for good, listened to since the kernel was made. The native builds have no bus. */
  busDown?: BusDown;
  /** How the isolate editor reads `parse.stats` (`?read=`), when the editor is an isolate. */
  read?: StatsReader | undefined;
};

/** How the editor shows its two viewers: side by side, or one above the other. */
export type Layout = 'side-by-side' | 'stacked';

const LAYOUTS: readonly (readonly [Layout, string])[] = [
  ['side-by-side', 'Side by side'],
  ['stacked', 'Stacked'],
];

/**
 * The header's layout switch. Under 1100 px the page always stacks and the
 * switch is hidden (page.css). The choice lasts until the page reloads.
 */
function LayoutSwitch({ layout, set }: { layout: Layout; set: (l: Layout) => void }) {
  return (
    <div className="layout seg" role="group" aria-label="Layout">
      <span className="seg-label" aria-hidden="true">
        Layout
      </span>
      <span className="seg-items">
        {LAYOUTS.map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === layout}
            onClick={() => set(value)}
          >
            {text}
          </button>
        ))}
      </span>
    </div>
  );
}

const NO_DURABILITY: Durability = { get: () => undefined, subscribe: () => () => {} };

/** Why the bus keeps persistent topics in memory, as the status bar says it. */
export const DEGRADED: Readonly<Record<Degraded, string>> = {
  another_tab: 'another tab holds the bus’s storage',
  no_sync_access: 'this browser gives the bus no file access',
  open_failed: 'the bus couldn’t open its storage',
};

const NO_BUS_DOWN: BusDown = { get: () => false, subscribe: () => () => {} };

/** What the status bar says once the bus is down for good, after its fourth crash in a row (isoloop/web#547). */
export const BUS_DOWN_TEXT = 'The bus stopped. Reload the page to start it again.';

export function Shell({
  build,
  where,
  useProgress,
  onSurface,
  failures,
  files,
  controls,
  restarts = 0,
  openSize,
  openId,
  durability = NO_DURABILITY,
  busDown = NO_BUS_DOWN,
  read,
}: ShellProps) {
  const surface = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>('side-by-side');
  const progress = useProgress();
  const shown = forOpenFile(progress, openId, failures.engine !== undefined);
  const degraded = useSyncExternalStore(
    (fn) => durability.subscribe(fn),
    () => durability.get(),
  );
  const busStopped = useSyncExternalStore(
    (fn) => busDown.subscribe(fn),
    () => busDown.get(),
  );
  const mfMessages = useMfMessages();
  useEffect(() => {
    const el = surface.current;
    return el ? onSurface(el) : undefined;
  }, [onSurface]);
  return (
    <>
      <header className="editor-header">
        <h1>Large-file editor</h1>
        <nav className="builds seg" aria-label="Builds">
          <span className="seg-label">Build</span>
          <span className="seg-items">
            {BUILDS.map((b) =>
              b === build ? (
                <span key={b} aria-current="page">
                  {BUILD_NAMES[b]}
                </span>
              ) : (
                <a key={b} href={buildHref(build, b)}>
                  {BUILD_NAMES[b]}
                </a>
              ),
            )}
          </span>
        </nav>
        <LayoutSwitch layout={layout} set={setLayout} />
        {controls}
      </header>
      <Strip
        progress={progress}
        openId={openId}
        openSize={openSize}
        read={read}
        engineStopped={failures.engine !== undefined}
      />
      {files}
      <div ref={surface} className="editor-surface" data-surface="editor" data-layout={layout} />
      <footer className="status-bar" role="status">
        <span data-build={build}>Build: {BUILD_NAMES[build]}</span>
        <span data-mode="editor">Editor: {WHERE[where.editor]}</span>
        <span data-mode="engine">Engine: {WHERE[where.engine]}</span>
        {/* An engine that failed before its first record isn't starting any more: its failure says why. */}
        {(shown || !failures.engine) && (
          <span data-engine={shown ? 'ready' : 'waiting'}>
            {shown ? progressText(shown, openSize) : 'Engine starting'}
          </span>
        )}
        {restarts > 0 && <span data-restarts={restarts}>Engine restarts: {restarts}</span>}
        {degraded && (
          <span data-degraded={degraded}>Topics kept in memory only: {DEGRADED[degraded]}</span>
        )}
        <span data-mf-messages={mfMessages.length} title={mfMessages.join('\n')}>
          {mfMessages.length === 0 ? 'No mf: warnings' : `${mfMessages.length} mf: warnings`}
        </span>
        {PARTS.map(
          (part) =>
            failures[part] && (
              <span key={part} data-failure={part}>
                {failures[part]}
              </span>
            ),
        )}
        {busStopped && <span data-failure="bus">{BUS_DOWN_TEXT}</span>}
      </footer>
    </>
  );
}

/** No lines parsed yet: what a file shows before its first progress record. */
const NO_LINES = { lines: 0, bytes: 0 } as const;

/**
 * The progress the status bar counts for the file open now. A record for
 * another file isn't this file's: before this file's first record the bar
 * shows what it shows for any file then, no lines parsed. After the engine
 * stopped for good this file gets no record, so, as for an engine that failed
 * before its first one, the bar shows only why it stopped. A record that
 * names no file, a restarted engine's first, still counts while the engine
 * can send more; once it stopped for good, that record is no file's
 * (isoloop/web#582).
 */
export function forOpenFile(
  progress: Progress | undefined,
  openId: string | undefined,
  engineFailed: boolean,
): Pick<Progress, 'lines' | 'bytes'> | undefined {
  if (!progress || openId === undefined || progress.id === openId) return progress;
  if (engineFailed) return undefined;
  return progress.id === undefined ? progress : NO_LINES;
}

/** Lines parsed, and the share of the open file when its size is known. */
export function progressText(
  progress: Pick<Progress, 'lines' | 'bytes'>,
  size: number | undefined,
): string {
  const lines = `${progress.lines.toLocaleString('en')} lines`;
  if (!size) return lines;
  return `${lines}, ${Math.min(100, Math.floor((progress.bytes / size) * 100))}% parsed`;
}

/** The `mf:` messages the loader posted in this page's workers (src/mf-loader.ts). */
function useMfMessages(): string[] {
  const [messages, setMessages] = useState<string[]>([]);
  useEffect(() => {
    const channel = new BroadcastChannel(mfChannel(PAGE_ID));
    channel.addEventListener('message', (e: MessageEvent<unknown>) =>
      setMessages((m) => [...m, String(e.data)]),
    );
    return () => channel.close();
  }, []);
  return messages;
}

/**
 * What the status bar says about a part that's down for good: it didn't
 * start, or it stopped after it had (a fourth crash within the restart
 * rule, decision 97).
 */
export function failureText(part: RemoteName, started: boolean, e: unknown): string {
  const why = e instanceof Error ? e.message : String(e);
  return started ? `The ${part} stopped: ${why}` : `The ${part} didn’t start: ${why}`;
}
