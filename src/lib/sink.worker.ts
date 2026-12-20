/// <reference lib="webworker" />
/**
 * Writes an incoming file straight into the Origin Private File System with a
 * synchronous access handle: no temporary swap file, no copy on close. This is
 * the fastest disk path browsers offer, and it only exists inside workers.
 *
 * Messages in:  {op:"open", dir, name} · {op:"write", buf} · {op:"close"} · {op:"abort"}
 * Messages out: {op:"opened"} · {op:"closed", size} · {op:"error", message}
 */
let handle: any = null;
let dirHandle: FileSystemDirectoryHandle | null = null;
let fileName = "";
let offset = 0;

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  try {
    if (m.op === "open") {
      const root = await navigator.storage.getDirectory();
      dirHandle = await root.getDirectoryHandle(m.dir, { create: true });
      fileName = m.name;
      const fh = await dirHandle.getFileHandle(m.name, { create: true });
      handle = await (fh as any).createSyncAccessHandle();
      offset = 0;
      self.postMessage({ op: "opened" });
    } else if (m.op === "write") {
      const n = handle.write(new Uint8Array(m.buf), { at: offset });
      offset += n;
      if (n !== m.buf.byteLength) throw new Error("short write: disk full?");
    } else if (m.op === "close") {
      handle.flush();
      const size = handle.getSize();
      handle.close();
      handle = null;
      self.postMessage({ op: "closed", size });
    } else if (m.op === "abort") {
      handle?.close();
      handle = null;
      await dirHandle?.removeEntry(fileName).catch(() => {});
      self.close();
    }
  } catch (err) {
    self.postMessage({ op: "error", message: (err as Error).message });
  }
};
