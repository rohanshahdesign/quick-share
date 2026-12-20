"use client";

/**
 * Where an incoming file goes while it arrives.
 *
 * Preferred: the Origin Private File System, the browser's private on-disk
 * storage for this site. Chunks are written to disk as they arrive, so a
 * file of any size (limited by free space, not RAM) can be received, and the
 * finished File is disk-backed: "Save" copies it to Downloads.
 *
 * Small files (under DISK_ABOVE) stay in memory: it's the fastest path and
 * they fit easily. Large files go to disk, through a worker with a
 * synchronous access handle where available (fast: direct writes, no copy),
 * else a writable stream (slower: writes land in a temporary file first).
 *
 * Fallback (browsers without OPFS): chunks held in memory, which is only safe
 * up to about 2 GB.
 */

/** Files up to this size are received in memory. */
export const DISK_ABOVE = 512 * 1024 * 1024;

export const MEMORY_LIMIT = 2 * 1024 * 1024 * 1024;
const DIR = "incoming";

export interface Sink {
  write(buf: ArrayBuffer): void;
  /** Resolves to the complete file once every write has landed. */
  finish(type: string): Promise<Blob>;
  abort(): void;
  /** Rejects if a write fails (e.g. the disk filled up). */
  failed: Promise<never>;
}

type Writable = { write(data: ArrayBuffer): Promise<void>; close(): Promise<void>; abort(): Promise<void> };

let opfsOk: boolean | null = null;
async function opfsUsable(): Promise<boolean> {
  if (opfsOk != null) return opfsOk;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(DIR, { create: true });
    const probe = await dir.getFileHandle(".probe", { create: true });
    opfsOk = typeof (probe as any).createWritable === "function";
    await dir.removeEntry(".probe").catch(() => {});
  } catch {
    opfsOk = false;
  }
  return opfsOk;
}

/** Whether this phone can take a file of this size right now, and why not. */
export async function canReceive(size: number): Promise<{ ok: boolean; reason?: string }> {
  if (await opfsUsable()) {
    try {
      const { quota = 0, usage = 0 } = await navigator.storage.estimate();
      const free = quota - usage;
      if (size * 1.02 + 50 * 1024 * 1024 > free) {
        return { ok: false, reason: `Not enough free space (${Math.round(free / 1e9 * 10) / 10} GB available)` };
      }
    } catch {
      /* no estimate: try anyway */
    }
    return { ok: true };
  }
  return size <= MEMORY_LIMIT ? { ok: true } : { ok: false, reason: "This browser can only receive files up to 2 GB" };
}

export function openSink(name: string, size = Infinity): Sink {
  if (size <= DISK_ABOVE) return memorySink();
  if (typeof Worker !== "undefined") {
    try {
      return workerSink(name);
    } catch {
      /* fall through to the writable-stream sink */
    }
  }
  return streamSink(name);
}

function memorySink(): Sink {
  const parts: ArrayBuffer[] = [];
  return {
    failed: new Promise<never>(() => {}),
    write: (buf) => void parts.push(buf),
    finish: async (type) => new Blob(parts, { type }),
    abort: () => void (parts.length = 0),
  };
}

/** Disk via a worker's synchronous access handle; falls back to memory if OPFS is missing. */
function workerSink(name: string): Sink {
  let fail!: (e: unknown) => void;
  const failed = new Promise<never>((_, rej) => (fail = rej));
  failed.catch(() => {});
  const fallback: ArrayBuffer[] = [];
  let mode: "pending" | "disk" | "memory" = "pending";
  const queued: ArrayBuffer[] = [];
  let closed: ((size: number) => void) | null = null;
  let worker: Worker | null = null;

  const ready = opfsUsable().then((ok) => {
    if (!ok) {
      mode = "memory";
      fallback.push(...queued.splice(0));
      return;
    }
    worker = new Worker(new URL("./sink.worker.ts", import.meta.url));
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.op === "opened") {
        mode = "disk";
        for (const b of queued.splice(0)) worker!.postMessage({ op: "write", buf: b }, [b]);
      } else if (m.op === "closed") {
        closed?.(m.size);
        worker?.terminate();
      } else if (m.op === "error") {
        fail(new Error(m.message));
        worker?.terminate();
      }
    };
    worker.postMessage({ op: "open", dir: DIR, name });
  });

  return {
    failed,
    write(buf) {
      if (mode === "disk") worker!.postMessage({ op: "write", buf }, [buf]);
      else if (mode === "memory") fallback.push(buf);
      else queued.push(buf);
    },
    async finish(type) {
      await ready;
      if (mode === "memory") return new Blob(fallback, { type });
      // Wait until the worker has opened the file, flushed, and closed it.
      const done = new Promise<number>((res) => (closed = res));
      const waitOpen = async () => {
        while (mode === "pending") await new Promise((r) => setTimeout(r, 20));
      };
      await Promise.race([waitOpen(), failed]);
      worker!.postMessage({ op: "close" });
      await Promise.race([done, failed]);
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(DIR, { create: true });
      const file = await (await dir.getFileHandle(name)).getFile();
      return file.slice(0, file.size, type);
    },
    abort() {
      void ready.then(() => worker?.postMessage({ op: "abort" }));
      fallback.length = 0;
    },
  };
}

function streamSink(name: string): Sink {
  let fail!: (e: unknown) => void;
  const failed = new Promise<never>((_, rej) => (fail = rej));
  failed.catch(() => {});

  // Disk sink, opened lazily; chunks queue on the chain until it's ready.
  const disk = (async () => {
    if (!(await opfsUsable())) return null;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(DIR, { create: true });
    const fh = await dir.getFileHandle(name, { create: true });
    const w = (await (fh as any).createWritable()) as Writable;
    return { dir, fh, w };
  })();

  const memory: ArrayBuffer[] = [];
  let chain: Promise<unknown> = disk;
  let broken = false;

  return {
    failed,
    write(buf) {
      if (broken) return;
      chain = chain.then(async () => {
        const d = await disk;
        if (d) await d.w.write(buf);
        else memory.push(buf);
      });
      chain.catch((e) => {
        broken = true;
        fail(e);
      });
    },
    async finish(type) {
      await chain;
      const d = await disk;
      if (!d) return new Blob(memory, { type });
      await d.w.close();
      const file = await d.fh.getFile();
      // getFile() has no MIME type for OPFS entries: rewrap with the real one.
      return file.slice(0, file.size, type);
    },
    abort() {
      broken = true;
      void disk.then(async (d) => {
        if (!d) return;
        await d.w.abort().catch(() => {});
        await d.dir.removeEntry(name).catch(() => {});
      });
    },
  };
}

/** Delete received files: this session's on leave, or anything over an hour old. */
export async function cleanupReceived(prefix?: string) {
  try {
    if (!(await opfsUsable())) return;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(DIR, { create: true });
    const stale: string[] = [];
    for await (const [name, handle] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
      if (prefix) {
        if (name.startsWith(prefix)) stale.push(name);
      } else if (handle.kind === "file") {
        const f = await (handle as FileSystemFileHandle).getFile().catch(() => null);
        if (!f || Date.now() - f.lastModified > 60 * 60 * 1000) stale.push(name);
      }
    }
    for (const n of stale) await dir.removeEntry(n).catch(() => {});
  } catch {
    /* storage unavailable */
  }
}
