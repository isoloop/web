// The block and crash controls (decisions 12 and 93), one group per part, in
// the page's header, as the dashboards' settings are, in all three builds.
// Each build passes what its controls call: the Isoloop build publishes
// `part.block` and kills an isolate's worker (decision 95), the native builds
// call the part. This file imports no Isoloop code, so the native shells can
// use it.
import type { RemoteName } from './remotes.ts';
import type { Where } from './Shell.tsx';

/** One part's controls, as a build wires them. */
export interface PartControl {
  /** The part is up to block and crash: loaded, and not crashed since. */
  up: boolean;
  /** Where the part runs, which says what its crash does. */
  where: Where;
  block(): void;
  crash(): void;
}

const NAMES: Readonly<Record<RemoteName, { label: string; the: string }>> = {
  engine: { label: 'Engine', the: 'engine' },
  editor: { label: 'Editor', the: 'editor' },
};

/** What the crash control does, by where the part runs (decision 93). */
export function crashTitle(part: RemoteName, where: Where): string {
  const { the } = NAMES[part];
  if (where === 'isolate') return `End the ${the}’s worker, as a crash would. Isoloop restarts it.`;
  if (where === 'worker')
    return `End the ${the}’s worker. The page starts a new one from the last checkpoint.`;
  return part === 'engine'
    ? 'Throw an error in the engine, on the main thread. Nothing restarts it.'
    : 'Throw an error while rendering. An error boundary catches it.';
}

function Group({ part, control }: { part: RemoteName; control: PartControl }) {
  const { label, the } = NAMES[part];
  return (
    <div role="group" aria-label={label} data-controls={part} className="seg">
      <span className="seg-label" aria-hidden="true">
        {label}:
      </span>
      <span className="seg-items">
        <button
          type="button"
          name="block"
          title={`Keep the ${the} busy for 3 s`}
          disabled={!control.up}
          onClick={() => control.block()}
        >
          Block for 3 s
        </button>
        <button
          type="button"
          name="crash"
          title={crashTitle(part, control.where)}
          disabled={!control.up}
          onClick={() => control.crash()}
        >
          Crash
        </button>
      </span>
    </div>
  );
}

export function Controls({ parts }: { parts: Readonly<Record<RemoteName, PartControl>> }) {
  return (
    <div className="part-controls">
      <Group part="engine" control={parts.engine} />
      <Group part="editor" control={parts.editor} />
    </div>
  );
}
