// Where the two remotes are served from: each team's own origin, as Module
// Federation remotes usually are. In dev and E2E they're two local ports
// (scripts/serve.ts); VITE_EDITOR_REMOTE and VITE_ENGINE_REMOTE at build time
// point a build elsewhere. Read by the page and by vite.config.ts, which puts the
// origins in the CSP (decision 14).

/**
 * The shell's own port, and each remote's, in dev and E2E. `devShell` serves
 * the E2E's development build of the shell, for e2e/strict-mode.spec.ts.
 */
export const PORTS = { shell: 4797, devShell: 4802, editor: 4800, engine: 4801 } as const;

export type RemoteName = 'editor' | 'engine';

/** The parts, in the order they start. */
export const PARTS: readonly RemoteName[] = ['engine', 'editor'];

/** Each remote's base URL, ending in `/`. */
export type RemoteBases = Readonly<Record<RemoteName, string>>;

export const LOCAL_BASES: RemoteBases = {
  editor: `http://localhost:${PORTS.editor}/`,
  engine: `http://localhost:${PORTS.engine}/`,
};

/** `value` without surrounding spaces, or `fallback` when nothing is left. */
const orLocal = (value: string | undefined, fallback: string): string => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
};

/**
 * Each remote's base: the one a build was pointed at (`VITE_EDITOR_REMOTE`,
 * `VITE_ENGINE_REMOTE`), trimmed, or the local port when that is unset,
 * empty or only spaces.
 */
export const basesFrom = (
  set: Readonly<Partial<Record<RemoteName, string | undefined>>>,
): RemoteBases => ({
  editor: orLocal(set.editor, LOCAL_BASES.editor),
  engine: orLocal(set.engine, LOCAL_BASES.engine),
});

/** Each remote's `remoteEntry.js`. */
export const entriesOf = (bases: RemoteBases): Record<RemoteName, string> => ({
  editor: new URL('remoteEntry.js', bases.editor).href,
  engine: new URL('remoteEntry.js', bases.engine).href,
});

/** The origins the CSP lets scripts and workers load from: each remote's. */
export const originsOf = (bases: RemoteBases): string[] => [
  ...new Set(Object.values(bases).map((b) => new URL(b).origin)),
];

/** Each remote's `remoteEntry.js`, from the bases the build was pointed at. */
export const entriesFromEnv = (): Record<RemoteName, string> =>
  entriesOf(
    basesFrom({
      editor: import.meta.env.VITE_EDITOR_REMOTE,
      engine: import.meta.env.VITE_ENGINE_REMOTE,
    }),
  );
