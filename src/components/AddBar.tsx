"use client";

import { useRef, useState } from "react";
import { contactItem, getLocation, itemFromText, itemsFromFiles, locationItem } from "@/lib/items";
import { nudgeAfterPaste } from "@/lib/install";
import { contactFromProfile, getProfile } from "@/lib/profile";
import type { ShareItem } from "@/lib/types";
import { IconCard, IconClipboard, IconFile, IconPhoto, IconPin, IconText } from "./Icons";
import { toast } from "./Toast";

/**
 * Every way to put something in the tray. The browser only ever sees what
 * the user explicitly picks: no gallery or contacts access.
 */
export function AddBar({ onAdd, compact }: { onAdd: (items: ShareItem[]) => void; compact?: boolean }) {
  const media = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  async function pick(list: FileList | null) {
    if (!list?.length) return;
    setBusy("files");
    const { items, rejected } = await itemsFromFiles(list);
    setBusy(null);
    if (rejected.length) toast(`${rejected[0].name}: ${rejected[0].reason}`);
    if (items.length) onAdd(items);
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      const item = itemFromText(text);
      if (item) {
        onAdd([item]);
        nudgeAfterPaste();
      } else toast("Clipboard is empty");
    } catch {
      setSheet(true);
    }
  }

  async function location() {
    setBusy("loc");
    try {
      onAdd([locationItem(await getLocation())]);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const actions = [
    { key: "paste", label: "Paste", Icon: IconClipboard, run: paste },
    { key: "media", label: "Photos", Icon: IconPhoto, run: () => media.current?.click() },
    { key: "files", label: "Files", Icon: IconFile, run: () => files.current?.click() },
    { key: "text", label: "Link / text", Icon: IconText, run: () => setSheet(true) },
    { key: "card", label: "My card", Icon: IconCard, run: () => onAdd([contactItem(contactFromProfile(getProfile()))]) },
    { key: "loc", label: "Location", Icon: IconPin, run: location },
  ];

  return (
    <>
      <div className={`no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 ${compact ? "" : "pb-1"}`}>
        {actions.map(({ key, label, Icon, run }) => (
          <button
            key={key}
            onClick={run}
            disabled={busy === key || (key === "media" && busy === "files")}
            className="flex min-w-[76px] shrink-0 flex-col items-center gap-1.5 rounded-2xl border border-line bg-panel px-3 py-3 text-[12px] text-white/85 transition active:scale-95 disabled:opacity-50"
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
      <input ref={media} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
      <input ref={files} type="file" multiple hidden onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
      {sheet && <TextSheet onClose={() => setSheet(false)} onAdd={(i) => { onAdd([i]); setSheet(false); }} />}
    </>
  );
}

function TextSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (i: ShareItem) => void }) {
  const [value, setValue] = useState("");
  const item = itemFromText(value);
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/60" onClick={onClose}>
      <div className="sheet mx-auto w-full max-w-md rounded-t-3xl border-t border-line bg-panel p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)]" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
        <h2 className="mb-3 text-lg font-semibold">Add a link or text</h2>
        <textarea
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Paste a link, or type a note…"
          rows={4}
          className="w-full resize-none rounded-2xl border border-line bg-ink p-3 text-[15px] outline-none focus:border-accent"
        />
        <div className="mt-1 h-5 text-[12px] text-mute">{item ? (item.kind === "url" ? "Will be shared as a link" : "Will be shared as text") : ""}</div>
        <button
          disabled={!item}
          onClick={() => item && onAdd(item)}
          className="mt-2 w-full rounded-2xl bg-white py-3.5 font-semibold text-black transition active:scale-[0.98] disabled:opacity-30"
        >
          Add to tray
        </button>
      </div>
    </div>
  );
}
