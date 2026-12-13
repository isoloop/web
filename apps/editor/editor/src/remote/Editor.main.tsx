// `./Editor`: the editor on the main thread. The shell loads it with the
// federation runtime's `loadRemote`, so `preact` is the shell's own copy
// through the share scope. In the Isoloop build it passes its kernel as the
// bus (`mountEditor`); in the native builds, which have no bus, a plain store
// of the same values (`mountNativeEditor`, decision 68). The viewer's and the
// query box's stylesheets are adopted into the document while the editor is
// mounted.
//
// On the main thread nothing supervises the editor, so an error boundary goes
// around its mount, as in the dashboards' native builds (decision 93): the
// crash control throws while rendering, the boundary shows why, and a reload
// is the way back. Each mount returns a handle the shell's controls call.
import type { EditorBus } from 'editor-contracts/bus';
import type { EditorSource, Watched } from 'editor-contracts/editor-source';
import {
  BLOCK_MS,
  busy,
  CURRENT,
  parseErrors,
  parseProgress,
  parseStats,
  partBlock,
  query,
  resultsPage,
  type LineError,
  type PartHandle,
  type Progress,
  type Stats,
} from 'editor-contracts';
import { Component, render, type ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { QUERY_CSS } from '../query/query-css.ts';
import type { PublishQuery } from '../query/QueryBox.tsx';
import { PAGE_TIMEOUT_MS, type RequestPage } from '../viewer/pages.ts';
import { VIEWER_CSS } from '../viewer/viewer-css.ts';
import { Editor, type EditorProps } from './Editor.tsx';

/** The hooks the editor reads with, as each entry passes them; `mountWith` adds the block's in the native builds. */
type Hooks = Omit<EditorProps, 'where' | 'useBlock'> & { useBlock?: () => void };

/** What the crash control throws while the editor renders; the boundary shows it. */
export const CRASH_MESSAGE = 'the crash control threw while rendering';

/**
 * Renders the editor into `el`, on the shell's kernel. The block control
 * reaches it on `part.block`, as in an isolate (decision 95); the handle's
 * `block` blocks at once.
 * @param el Where to render.
 * @param bus The shell's kernel.
 * @returns Unmounts, blocks or crashes it.
 */
export function mountEditor(el: Element, bus: EditorBus): PartHandle {
  const useProgress = (): Progress | undefined => {
    const [progress, setProgress] = useState<Progress>();
    useEffect(
      () => bus.watch(parseProgress, (view) => setProgress(view.get(null)), { keys: [null] }),
      [],
    );
    return progress;
  };
  const useStats = (): Stats | undefined => {
    const [stats, setStats] = useState<Stats>();
    useEffect(
      () => bus.watch(parseStats, (view) => setStats(view.get(null)), { keys: [null] }),
      [],
    );
    return stats;
  };
  // From `earliest`, so a remounted editor lists the errors again; each names its file.
  const useErrors = (onError: (error: LineError) => void): void => {
    useEffect(
      () => bus.subscribe(parseErrors, (record) => onError(record.value), { from: 'earliest' }),
      [onError],
    );
  };
  const requestPage: RequestPage = (ask) =>
    bus.request(resultsPage, ask, { timeoutMs: PAGE_TIMEOUT_MS });
  const useRequestPage = (): RequestPage => requestPage;
  // Under `CURRENT`: `query` is compacted, and a keyless record would never be removed.
  const publishQuery: PublishQuery = (value) => bus.publish(query, value, { key: CURRENT });
  const usePublishQuery = (): PublishQuery => publishQuery;
  // From `latest`, while mounted: a crashed editor blocks nothing.
  const useBlock = (): void => {
    useEffect(
      () =>
        bus.subscribe(
          partBlock,
          (record) => {
            if (record.value.part === 'editor') busy(BLOCK_MS);
          },
          { from: 'latest' },
        ),
      [],
    );
  };
  return mountWith(el, {
    useProgress,
    useRequestPage,
    useStats,
    useErrors,
    usePublishQuery,
    useBlock,
  });
}

/** A hook that reads a {@link Watched} value. */
function watchedHook<T>(watched: Watched<T>): () => T | undefined {
  return () => {
    const [value, setValue] = useState(() => watched.get());
    useEffect(() => {
      setValue(watched.get());
      return watched.subscribe(() => setValue(watched.get()));
    }, []);
    return value;
  };
}

/**
 * Renders the editor into `el` in a native build (decisions 8 and 68): no
 * bus, and no watchers; it reads the shell's store. The shell calls the
 * handle's `block` directly.
 * @param el Where to render.
 * @param source The engine's values and calls, as the shell keeps them.
 * @returns Unmounts, blocks or crashes it.
 */
export function mountNativeEditor(el: Element, source: EditorSource): PartHandle {
  const useErrors = (onError: (error: LineError) => void): void => {
    useEffect(() => source.errors(onError), [onError]);
  };
  const requestPage: RequestPage = (ask) => source.page(ask);
  const publishQuery: PublishQuery = (value) => source.query(value);
  return mountWith(el, {
    useProgress: watchedHook(source.progress),
    useStats: watchedHook(source.stats),
    useErrors,
    useRequestPage: () => requestPage,
    usePublishQuery: () => publishQuery,
  });
}

/** A signal with no value: the handle fires it, a mounted component hears it. */
function signal() {
  const listeners = new Set<() => void>();
  return {
    fire: () => {
      for (const fn of listeners) fn();
    },
    listen(fn: () => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

type Signal = ReturnType<typeof signal>;

/** The idiomatic defence a native app has: an error boundary around the editor's mount. */
class Boundary extends Component<{ children: ComponentChildren }, { error: string | undefined }> {
  override state: { error: string | undefined } = { error: undefined };
  static override getDerivedStateFromError(e: unknown): { error: string } {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  override render() {
    if (this.state.error === undefined) return this.props.children;
    return (
      <section class="editor-crashed" data-crashed="editor" role="alert">
        <p>The editor crashed: {this.state.error}</p>
        <p>Reload the page to start it again.</p>
      </section>
    );
  }
}

/** Throws while rendering once the crash control fires: the boundary above it catches it. */
function Crashing({ crash, children }: { crash: Signal; children: ComponentChildren }) {
  const [crashed, setCrashed] = useState(false);
  useEffect(() => crash.listen(() => setCrashed(true)), []);
  if (crashed) throw new Error(CRASH_MESSAGE);
  return <>{children}</>;
}

function mountWith(el: Element, { useBlock, ...hooks }: Hooks): PartHandle {
  const sheets = [VIEWER_CSS, QUERY_CSS].map((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...sheets];
  const block = signal();
  const crash = signal();
  // Where the entry has no block of its own (the native builds), the handle's blocks the editor while mounted.
  const useBlockCall = (): void => {
    useEffect(() => block.listen(() => busy(BLOCK_MS)), []);
  };
  render(
    <Boundary>
      <Crashing crash={crash}>
        <Editor where="main" {...hooks} useBlock={useBlock ?? useBlockCall} />
      </Crashing>
    </Boundary>,
    el,
  );
  return {
    stop: () => {
      render(null, el);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => !sheets.includes(s));
    },
    block: useBlock ? () => busy(BLOCK_MS) : block.fire,
    crash: crash.fire,
  };
}
