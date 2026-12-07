// The shell's page (decision 1): the layout, the editor's surface and the
// status bar. Opening files (A6) and the metrics strip (A7) come later.
import type { Kernel } from '@isoloop/host';
import { parseProgress } from 'editor-contracts';
import { useEffect, useRef, useState } from 'react';
import type { ParseProgress } from '../../engine/src/contract/engine.ts';
import { MF_CHANNEL } from './mf-channel.ts';
import type { Modes } from './mode.ts';

const WHERE = { main: 'main thread', isolate: 'isolate' } as const;

export type ShellProps = {
  kernel: Kernel;
  modes: Modes;
  /** Starts the editor into its surface, once it's in the page. */
  onSurface: (surface: HTMLElement) => void;
  /** Why a remote failed to start, if one did. */
  failure: string | undefined;
};

export function Shell({ kernel, modes, onSurface, failure }: ShellProps) {
  const surface = useRef<HTMLDivElement>(null);
  const progress = useProgress(kernel);
  const mfMessages = useMfMessages();
  useEffect(() => {
    if (surface.current) onSurface(surface.current);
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
        {failure && <span data-failure>{failure}</span>}
      </footer>
    </>
  );
}

/** The engine's newest progress, watched on the kernel (decision 10). */
function useProgress(kernel: Kernel): ParseProgress | undefined {
  const [progress, setProgress] = useState<ParseProgress>();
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
