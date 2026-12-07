/// <reference types="vite/client" />
/// <reference types="@isoloop/vite/client" />

interface ImportMetaEnv {
  /** The editor remote's base URL, ending in `/`. Default: the local port (src/remotes.ts). */
  readonly VITE_EDITOR_REMOTE?: string;
  /** The engine remote's base URL, ending in `/`. Default: the local port. */
  readonly VITE_ENGINE_REMOTE?: string;
}
