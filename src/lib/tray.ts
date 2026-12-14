"use client";

import { createStore, useStore } from "./store";
import type { ShareItem } from "./types";

/**
 * Items queued to share. Lives in memory only; files are the File objects
 * the user picked, so nothing is copied or uploaded anywhere.
 */
function sameItem(a: ShareItem, b: ShareItem): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "contact":
      return true;
    case "url":
      return a.url === b.url;
    case "text":
      return a.text === b.text;
    case "file":
      return !!a.file && !!b.file && a.file.name === b.file.name && a.file.size === b.file.size && a.file.lastModified === b.file.lastModified;
    default:
      return false;
  }
}

export const trayStore = createStore<ShareItem[]>([]);

export const tray = {
  add(items: ShareItem[]) {
    trayStore.set((prev) => {
      const next = [...prev];
      for (const it of items) {
        const i = next.findIndex((p) => sameItem(p, it));
        if (i === -1) next.push(it);
        else if (it.kind === "contact") next[i] = it; // newest card wins
      }
      return next;
    });
  },
  remove(id: string) {
    trayStore.set((prev) => prev.filter((p) => p.id !== id));
  },
  clear() {
    trayStore.set([]);
  },
  take(): ShareItem[] {
    const items = trayStore.get();
    trayStore.set([]);
    return items;
  },
};

export const useTray = () => useStore(trayStore, []);
