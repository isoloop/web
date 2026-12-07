// Where the two remotes are served from: each team's own origin, as Module
// Federation remotes usually are. In dev and E2E they're two local ports
// (scripts/serve.ts); EDITOR_REMOTE and ENGINE_REMOTE at build time point a
// build elsewhere. Read by the page and by vite.config.ts, which puts the
// origins in the CSP (decision 14).

/** The shell's own port, and each remote's, in dev and E2E. */
export const PORTS = { shell: 4797, editor: 4798, engine: 4799 } as const;

export type RemoteName = 'editor' | 'engine';

/** Each remote's base URL, ending in `/`. */
export type RemoteBases = Readonly<Record<RemoteName, string>>;

export const LOCAL_BASES: RemoteBases = {
  editor: `http://localhost:${PORTS.editor}/`,
  engine: `http://localhost:${PORTS.engine}/`,
};

/** Each remote's `remoteEntry.js`. */
export const entriesOf = (bases: RemoteBases): Record<RemoteName, string> => ({
  editor: new URL('remoteEntry.js', bases.editor).href,
  engine: new URL('remoteEntry.js', bases.engine).href,
});

/** The origins the CSP lets scripts and workers load from: each remote's. */
export const originsOf = (bases: RemoteBases): string[] => [
  ...new Set(Object.values(bases).map((b) => new URL(b).origin)),
];
