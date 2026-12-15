"use client";

import type { ReactNode } from "react";
import { formatBytes, hostOf, kindLabel, linkSource } from "@/lib/items";
import type { WireItem } from "@/lib/types";
import { Avatar } from "./Avatar";

function tag(item: WireItem): string {
  switch (item.kind) {
    case "url":
      return linkSource(item.url!).short;
    case "text":
      return "TXT";
    case "location":
      return "PIN";
    default: {
      const m = item.mime ?? "";
      if (m.startsWith("image/")) return "IMG";
      if (m.startsWith("video/")) return "VID";
      if (m.startsWith("audio/")) return "AUD";
      if (m === "application/pdf") return "PDF";
      const ext = item.name.split(".").pop();
      return ext && ext.length <= 4 && ext !== item.name ? ext.toUpperCase() : "FILE";
    }
  }
}

function Thumb({ item }: { item: WireItem }) {
  const box = "grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-[10px]";
  if (item.preview)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={item.preview} alt="" className={`${box} object-cover`} />;
  if (item.kind === "contact") return <Avatar name={item.contact?.name ?? item.name} src={item.contact?.avatar} size={44} />;
  return (
    <div className={`${box} bg-raised font-mono text-[11px] font-medium tracking-wider text-paper ring-1 ring-line`}>{tag(item)}</div>
  );
}

function subtitle(item: WireItem): string {
  switch (item.kind) {
    case "url":
      return hostOf(item.url!);
    case "text":
      return item.text!.length > 80 ? item.text!.slice(0, 80) + "…" : item.text!;
    case "contact": {
      const c = item.contact!;
      const bits = [c.phone && "phone", c.email && "email", c.instagram && "instagram", c.linkedin && "linkedin", c.website && "web"].filter(Boolean);
      return bits.length ? bits.join(" · ") : "name only";
    }
    case "location":
      return `${item.location!.lat.toFixed(4)}, ${item.location!.lng.toFixed(4)}`;
    default:
      return `${kindLabel(item).toLowerCase()} · ${formatBytes(item.size)}`;
  }
}

export function ItemCard({
  item,
  right,
  progress,
  footer,
  dim,
}: {
  item: WireItem;
  right?: ReactNode;
  progress?: number;
  footer?: ReactNode;
  dim?: boolean;
}) {
  const title = item.kind === "contact" ? item.contact?.name : item.kind === "file" || item.kind === "url" ? item.name : kindLabel(item);
  return (
    <div className={`pop relative overflow-hidden rounded-2xl bg-surface ring-1 ring-line ${dim ? "opacity-45" : ""}`}>
      <div className="flex items-center gap-3 p-2.5 pr-3">
        <Thumb item={item} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium tracking-[-0.01em]">{title}</div>
          <div className="truncate font-mono text-[11.5px] text-mute">{subtitle(item)}</div>
        </div>
        {right}
      </div>
      {footer && <div className="border-t border-line px-3 py-2.5">{footer}</div>}
      {progress != null && progress < 1 && (
        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-line">
          <div className="h-full bg-signal transition-[width] duration-150" style={{ width: `${Math.max(2, progress * 100)}%` }} />
        </div>
      )}
    </div>
  );
}
