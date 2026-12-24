// The shell's file controls (decisions 5, 9, 27 to 29): drop or pick a file,
// generate one, reopen a stored one, and clear them. Without OPFS (decision
// 28) the stored files are hidden and the generator offers only the sizes
// that fit in memory. A switch shows either the Open view (pick, stored
// files) or the Generate view; dropping a file works on either, and the line
// naming the open file shows under both.
import type { KeepReply } from 'editor-contracts';
import { MEMORY_MAX_BYTES } from 'editor-contracts/values';
import { bytesOf, generatedName, SIZES_MIB } from 'editor-generator';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import type { Current, Files } from './files.ts';
import type { Locks } from './locks.ts';
import {
  checkSpace,
  clearStored,
  listStored,
  removeKeepPart,
  sweepParts,
  type Directory,
  type HeldTries,
  type Stored,
} from './storage.ts';

export type OpenFilesProps = {
  files: Files;
  /** OPFS, or undefined where the page has none. */
  root: Directory | undefined;
  locks: Locks;
  /** The file open now, if any. */
  current: Current | undefined;
  /**
   * Whether "keep for later" is offered: only with OPFS (decision 28) and
   * the engine in an isolate: on the main thread, which has no sync access
   * handle, the engine answers `file.keep` with `no_opfs` (decisions 80, 84).
   */
  canKeep: boolean;
  /**
   * Whether "generate logs" is offered: only in the Isoloop build, where the
   * generator runs as an isolate (decision 5). The native builds open the
   * files it stored. Default: offered.
   */
  canGenerate?: boolean;
  /**
   * Whether the engine is listening for `file.keep` now (src/engine-ready.ts):
   * Keep waits while it starts or restarts, since a request sent then is lost.
   */
  engineReady: boolean;
};

const REFUSED: Readonly<Record<Extract<KeepReply, { refused: string }>['refused'], string>> = {
  no_space: 'Not enough storage to keep it. Clear stored files, or keep a smaller file.',
  no_opfs: 'The engine has no storage to keep it in.',
  not_open: 'That file is no longer open, so it wasn’t kept.',
  failed:
    'The file couldn’t be kept. If its name is very long or has unusual characters, rename it and try again.',
};

/** What the page says for each `file.keep` answer. */
export const keptText = (reply: KeepReply): string =>
  'path' in reply
    ? 'Kept: it’s in the stored files, and opens again after a reload.'
    : REFUSED[reply.refused];

/**
 * How the sweep after a failed generation tries a part the killed worker
 * still holds: 20 tries 250 ms apart, about 5 s, as `removeKeepPart` does.
 */
export const AFTER_FAILURE = { tries: 20, retryMs: 250 } as const;

/** The two views of the file controls, as the switch names them. */
export type FilesView = 'open' | 'generate';
const VIEWS: readonly (readonly [FilesView, string])[] = [
  ['open', 'Open'],
  ['generate', 'Generate'],
];

const MIB = 1024 * 1024;
const sizeText = (bytes: number): string =>
  bytes < MIB ? `${Math.ceil(bytes / 1024)} KiB` : `${(bytes / MIB).toFixed(1)} MiB`;
const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * "Generate logs": opens the stored file of that size and seed when there is
 * one, otherwise checks the space and has the generator make it.
 * @returns What the page says instead, when it refused; rejects when the
 * generator failed.
 */
export async function generateLogs(
  { files, root, locks }: Pick<OpenFilesProps, 'files' | 'root' | 'locks'>,
  mib: number,
  seed: number,
  retry: HeldTries = AFTER_FAILURE,
): Promise<string | undefined> {
  const name = generatedName(mib, seed);
  // The same size and seed give the same bytes: a stored one is opened as
  // it is. Read from OPFS now, not the list on the page: another tab may
  // have made it since, and may have it open.
  const have = root && (await listStored(root)).find((s) => s.path.endsWith(`/${name}`));
  if (have) {
    await files.openStored(have);
    return undefined;
  }
  if (root) {
    const refused = await checkSpace(bytesOf(mib));
    if (refused) return refused;
  }
  try {
    await files.generate(mib, seed);
  } catch (e) {
    // A failed generator never wrote the final name; its part goes, now
    // its open's lock is free, once the killed worker lets go of it. The
    // page says what failed meanwhile.
    if (root) void sweepParts(root, locks, retry).catch(() => {});
    throw new Error(`The generator didn’t finish: ${why(e)}`, { cause: e });
  }
  return undefined;
}

export function OpenFiles({
  files,
  root,
  locks,
  current,
  canKeep,
  canGenerate = true,
  engineReady,
}: OpenFilesProps) {
  const [stored, setStored] = useState<Stored[]>([]);
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [mib, setMib] = useState<number>(SIZES_MIB[0]);
  const [seed, setSeed] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState<FilesView>('open');
  const picker = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    if (root) setStored(await listStored(root));
  }, [root]);
  useEffect(() => {
    void refresh();
  }, [refresh, current]);

  /** Runs one action at a time, showing what it does and why it failed. */
  const act = async (label: string, action: () => Promise<string | undefined>) => {
    setBusy(label);
    setMessage(undefined);
    try {
      setMessage(await action());
    } catch (e) {
      console.error(e);
      setMessage(why(e));
    } finally {
      setBusy(undefined);
      void refresh();
    }
  };

  const open = (file: File | undefined) => {
    if (file && busy === undefined)
      void act(`Opening ${file.name}`, () => files.openFile(file).then(() => undefined));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!busy) open(e.dataTransfer.files[0]);
  };

  const sizes = root ? SIZES_MIB : SIZES_MIB.filter((s) => bytesOf(s) <= MEMORY_MAX_BYTES);
  const generate = () =>
    void act(`Generating ${mib} MiB`, () => generateLogs({ files, root, locks }, mib, seed));
  const clear = () =>
    void act('Clearing stored files', async () => {
      if (!root) return undefined;
      const { removed, inUse } = await clearStored(root, locks);
      return inUse.length === 0
        ? `Removed ${removed} files.`
        : `Removed ${removed} files. Still open, so kept: ${inUse.join(', ')}.`;
    });

  return (
    <section
      className="open-files"
      aria-label="Files"
      data-dragging={dragging || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div className="files-view seg" role="group" aria-label="Open or generate">
        <span className="seg-items">
          {VIEWS.map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === view}
              onClick={() => setView(value)}
            >
              {text}
            </button>
          ))}
        </span>
      </div>
      {view === 'open' && (
        <>
          <div className="open-files-row">
            {/* A button, so the keyboard reaches it: the input it opens is hidden. */}
            <button
              type="button"
              className="ui-button"
              disabled={busy !== undefined}
              onClick={() => picker.current?.click()}
            >
              Open a file
            </button>
            <input
              ref={picker}
              type="file"
              accept=".ndjson,.jsonl,.json,.log,.txt,application/x-ndjson,application/json,text/plain"
              disabled={busy !== undefined}
              onChange={(e) => {
                open(e.currentTarget.files?.[0]);
                e.currentTarget.value = '';
              }}
              hidden
            />
            <span>or drop one here. It’s read where it is and never leaves the device.</span>
          </div>
          {root && (
            <div className="open-files-row" data-stored={stored.length}>
              <span>Stored on this device:</span>
              {stored.length === 0 && <span>none</span>}
              <ul className="stored-files">
                {stored.map((s) => (
                  <li key={s.path}>
                    <button
                      type="button"
                      className="ui-button"
                      disabled={busy !== undefined}
                      onClick={() =>
                        void act(`Opening ${s.name}`, () =>
                          files.openStored(s).then(() => undefined),
                        )
                      }
                    >
                      {s.name}
                    </button>{' '}
                    {sizeText(s.size)}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="ui-button"
                disabled={busy !== undefined}
                onClick={clear}
              >
                Clear stored files
              </button>
            </div>
          )}
        </>
      )}
      {view === 'generate' &&
        (canGenerate ? (
          <div className="open-files-row">
            <label>
              Size{' '}
              <select
                value={mib}
                onChange={(e) => setMib(Number(e.currentTarget.value))}
                data-sizes={sizes.join(',')}
              >
                {sizes.map((s) => (
                  <option key={s} value={s}>
                    {s} MiB
                  </option>
                ))}
              </select>
            </label>
            <label>
              Seed{' '}
              <input
                type="number"
                min={1}
                step={1}
                value={seed}
                onChange={(e) =>
                  setSeed(Math.max(1, Math.floor(Number(e.currentTarget.value)) || 1))
                }
              />
            </label>
            <button
              type="button"
              className="ui-button"
              disabled={busy !== undefined}
              onClick={generate}
            >
              Generate logs
            </button>
            {!root && (
              <span>Without storage for the page, files over 60 MiB can’t be generated.</span>
            )}
          </div>
        ) : (
          <p className="open-files-row" data-no-generator>
            Generating logs needs the Isoloop build.
            {root && ' Files stored there are listed under Open.'}
          </p>
        ))}
      {current && (
        <p data-current={current.id}>
          Open: {current.name}, {sizeText(current.size)}.
          {!current.stored && ' It isn’t stored on this device: a reload loses it.'}{' '}
          {!current.stored && canKeep && (
            <button
              type="button"
              className="ui-button"
              disabled={busy !== undefined || !engineReady}
              onClick={() =>
                void act(`Keeping ${current.name}`, async () => {
                  try {
                    const reply = await files.keep();
                    return reply && keptText(reply);
                  } catch (e) {
                    // What a crashed copy left goes, before Keep is offered again.
                    if (root) await removeKeepPart(root, current).catch(() => {});
                    throw e;
                  }
                })
              }
            >
              Keep for later
            </button>
          )}
        </p>
      )}
      {busy && <p data-busy>{busy}…</p>}
      {message && <p data-message>{message}</p>}
    </section>
  );
}
