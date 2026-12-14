/// <reference types="vite/client" />
/// <reference types="@isoloop/vite/client" />

interface ImportMetaEnv {
  /** The editor remote's base URL, ending in `/`. Default: the local port (src/remotes.ts). */
  readonly VITE_EDITOR_REMOTE?: string;
  /** The engine remote's base URL, ending in `/`. Default: the local port. */
  readonly VITE_ENGINE_REMOTE?: string;
  /** `1` in the build the E2E specs run against: the page exposes `editorE2E` (src/main.tsx). */
  readonly VITE_EDITOR_E2E?: string;
}
