// OPFS helpers shared by the isolates. The editor's files live under `editor/`,
// apart from the bus's `isoloop/topics/`.
export async function dir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('editor', { create: true });
}

export async function sync(path: string, create = false): Promise<FileSystemSyncAccessHandle> {
  const f = await (await dir()).getFileHandle(path, { create });
  return (f as unknown as { createSyncAccessHandle(): Promise<FileSystemSyncAccessHandle> }).createSyncAccessHandle();
}

/** Lets queued messages run: one macrotask, without setTimeout's clamping. */
export const yieldTask = (): Promise<void> =>
  new Promise((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      r();
    };
    c.port2.postMessage(0);
  });

export const NL = 10;
export function countNl(b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < b.length; i++) if (b[i] === NL) n++;
  return n;
}
