// The shell's page (decision 1): the layout, the editor's surface and the
// status bar. Opening files (A6) and the metrics strip (A7) come later.
import type { Kernel } from '@isoloop/host';
import { parseProgress, type Progress } from 'editor-contracts';
import { useEffect, useRef, useState } from 'react';
import { MF_CHANNEL } from './mf-channel.ts';
import { PARTS } from './parts.ts';
import type { Modes } from './mode.ts';
import type { RemoteName } from './remotes.ts';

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
};

export function Shell({ kernel, modes, onSurface, failures }: ShellProps) {
  const surface = useRef<HTMLDivElement>(null);
  const progress = useProgress(kernel);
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
      <div ref={surface} className="editor-surface" data-surface="editor" />
      <footer className="status-bar" role="status">
        <span data-mode="editor">Editor: {WHERE[modes.editor]}</span>
        <span data-mode="engine">Engine: {WHERE[modes.engine]}</span>
        <span data-engine={progress ? 'ready' : 'waiting'}>
          {progress ? `${progress.lines} lines` : 'Engine starting'}
        </span>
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
