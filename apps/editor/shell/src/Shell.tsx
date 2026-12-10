// The shell's page (decision 1): the layout, the file controls, the editor's
// surface and the status bar. The metrics strip (A7) comes later.
import type { Kernel, KernelEvents } from '@isoloop/host';
import { parseProgress, type Progress } from 'editor-contracts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MF_CHANNEL } from './mf-channel.ts';
import { PARTS } from './parts.ts';
import type { Modes } from './mode.ts';
import type { RemoteName } from './remotes.ts';

type DurabilityDegraded = KernelEvents['bus:durability_degraded']['reason'];

const WHERE = { main: 'main thread', isolate: 'isolate' } as const;

/** Why each part that failed to start didn't, by part. */
export type Failures = Readonly<Partial<Record<RemoteName, string>>>;

export type ShellProps = {
  kernel: Kernel;
  modes: Modes;
  /** Starts the parts, the editor into its surface, once it's in the page; returns the function that stops them. */
  onSurface: (surface: HTMLElement) => () => void;
  /** Why each remote that failed to start didn't. */
  failures: Failures;
  /** The file controls (src/OpenFiles.tsx). */
  files?: ReactNode;
  /** The size of the file open now, for the share parsed. */
  openSize?: number | undefined;
};

/** Why the bus keeps persistent topics in memory, as the status bar says it. */
export const DEGRADED: Readonly<Record<DurabilityDegraded, string>> = {
  another_tab: 'another tab holds the bus’s storage',
  no_sync_access: 'this browser gives the bus no file access',
  open_failed: 'the bus couldn’t open its storage',
};

export function Shell({ kernel, modes, onSurface, failures, files, openSize }: ShellProps) {
  const surface = useRef<HTMLDivElement>(null);
  const progress = useProgress(kernel);
  const degraded = useDegraded(kernel);
  const mfMessages = useMfMessages();
  useEffect(() => {
    const el = surface.current;
    return el ? onSurface(el) : undefined;
  }, [onSurface]);
  return (
    <>
      <header className="editor-header">
        <h1>Large-file editor</h1>
      </header>
      {files}
      <div ref={surface} className="editor-surface" data-surface="editor" />
      <footer className="status-bar" role="status">
        <span data-mode="editor">Editor: {WHERE[modes.editor]}</span>
        <span data-mode="engine">Engine: {WHERE[modes.engine]}</span>
        <span data-engine={progress ? 'ready' : 'waiting'}>
          {progress ? progressText(progress, openSize) : 'Engine starting'}
        </span>
        {degraded && (
          <span data-degraded={degraded}>Topics kept in memory only: {DEGRADED[degraded]}</span>
        )}
        <span data-mf-messages={mfMessages.length} title={mfMessages.join('\n')}>
          {mfMessages.length === 0
            ? 'Shared modules: one copy'
            : `${mfMessages.length} mf: messages`}
        </span>
        {PARTS.map(
          (part) =>
            failures[part] && (
              <span key={part} data-failure={part}>
                {failures[part]}
              </span>
            ),
        )}
      </footer>
    </>
  );
}

/** Lines parsed, and the share of the open file when its size is known. */
export function progressText(progress: Progress, size: number | undefined): string {
  const lines = `${progress.lines.toLocaleString('en')} lines`;
  if (!size) return lines;
  return `${lines}, ${Math.min(100, Math.floor((progress.bytes / size) * 100))}% parsed`;
}

/** Why persistent topics run in memory, from the kernel's `bus:durability_degraded` (decision 30). */
function useDegraded(kernel: Kernel): DurabilityDegraded | undefined {
  const [reason, setReason] = useState<DurabilityDegraded>();
  useEffect(() => kernel.on('bus:durability_degraded', (e) => setReason(e.reason)), [kernel]);
  return reason;
}

/** The engine's newest progress, watched on the kernel (decision 10). */
function useProgress(kernel: Kernel): Progress | undefined {
  const [progress, setProgress] = useState<Progress>();
  useEffect(
    () => kernel.watch(parseProgress, (view) => setProgress(view.get(null)), { keys: [null] }),
    [kernel],
  );
  return progress;
}

/** The `mf:` messages the workers' loader posted (src/mf-loader.ts). */
function useMfMessages(): string[] {
  const [messages, setMessages] = useState<string[]>([]);
  useEffect(() => {
    const channel = new BroadcastChannel(MF_CHANNEL);
    channel.addEventListener('message', (e: MessageEvent<unknown>) =>
      setMessages((m) => [...m, String(e.data)]),
    );
    return () => channel.close();
  }, []);
  return messages;
}
