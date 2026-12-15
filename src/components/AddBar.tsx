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
            className="flex min-w-[78px] shrink-0 flex-col items-center justify-center gap-2 rounded-2xl bg-surface px-3 py-3.5 text-center text-[12.5px] font-medium tracking-[-0.01em] text-paper ring-1 ring-line transition active:scale-95 active:bg-raised disabled:opacity-40"
          >
            <Icon width={21} height={21} strokeWidth={1.7} className="text-signal" />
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
    <div className="fixed inset-0 z-40 flex items-end bg-black/70 backdrop-blur-[2px]" onClick={onClose}>
      <div className="sheet mx-auto w-full max-w-md rounded-t-[28px] bg-surface p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] ring-1 ring-line" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-5 h-1 w-9 rounded-full bg-line-strong" />
        <div className="label mb-1">Add</div>
        <h2 className="mb-4 text-[26px] font-medium leading-none tracking-[-0.04em]">A link or a note</h2>
        <textarea
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Paste a link, or type a note…"
          rows={4}
          className="w-full resize-none rounded-2xl bg-ink p-3.5 text-[15px] outline-none ring-1 ring-line placeholder:text-faint focus:ring-paper/40"
        />
        <div className="label mt-2 h-4 !normal-case !tracking-normal">{item ? (item.kind === "url" ? "Will be shared as a link" : "Will be shared as text") : ""}</div>
        <button
          disabled={!item}
          onClick={() => item && onAdd(item)}
          className="btn btn-primary mt-3 w-full py-3.5 disabled:opacity-25"
        >
          Add to tray
        </button>
      </div>
    </div>
  );
}
