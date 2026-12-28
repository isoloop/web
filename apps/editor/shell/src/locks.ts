// Which files a tab has open, told with Web Locks (decision 77). A tab holds
// `editor-open:<id>` for the file it has open, and a shared
// `editor-file:<path>` when that file is stored in OPFS. The browser lets go
// of both when the tab closes or crashes, so another tab's sweep can then
// remove what was left. An engine that restarts keeps its tab's locks, and
// resumes on its output (decision 27).

/** The lock a tab holds while the file `id` is open. */
export const openLock = (id: string): string => `editor-open:${id}`;
/** The lock a tab shares while it has the stored file at `path` open. */
export const fileLock = (path: string): string => `editor-file:${path}`;

export interface Locks {
  /** Takes `name` and holds it until the returned function is called. */
  hold(name: string, mode: 'exclusive' | 'shared'): Promise<() => void>;
  /**
   * Runs `fn` holding `name` alone, when no one holds it; otherwise
   * returns `false` without running it.
   */
  ifFree<T>(name: string, fn: () => Promise<T>): Promise<T | false>;
}

/** {@link Locks} on `navigator.locks`. */
export function webLocks(locks: LockManager = navigator.locks): Locks {
  return {
    hold(name, mode) {
      return new Promise((granted, refused) => {
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        locks
          .request(name, { mode }, () => {
            granted(release);
            return held;
          })
          .catch(refused);
      });
    },
    async ifFree(name, fn) {
      return locks.request(name, { ifAvailable: true }, (lock) => (lock ? fn() : false));
    },
  };
}
