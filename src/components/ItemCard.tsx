"use client";

import type { ReactNode } from "react";
import { formatBytes, hostOf, kindLabel, linkSource } from "@/lib/items";
import type { WireItem } from "@/lib/types";
import { IconCard, IconFile, IconLink, IconPhoto, IconPin, IconText, IconVideo } from "./Icons";
import { Avatar } from "./Avatar";

function Thumb({ item }: { item: WireItem }) {
  const box = "grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl";
  if (item.preview)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={item.preview} alt="" className={`${box} object-cover`} />;
  switch (item.kind) {
    case "url": {
      const s = linkSource(item.url!);
      return (
        <div className={`${box} bg-gradient-to-br ${s.tone}`}>
          <IconLink className="text-white" />
        </div>
      );
    }
    case "contact":
      return <Avatar name={item.contact?.name ?? item.name} src={item.contact?.avatar} size={48} />;
    case "location":
      return (
        <div className={`${box} bg-gradient-to-br from-emerald-600 to-lime-400`}>
          <IconPin className="text-white" />
        </div>
      );
    case "text":
      return (
        <div className={`${box} bg-white/10`}>
          <IconText />
        </div>
      );
    default: {
      const Icon = item.mime?.startsWith("image/") ? IconPhoto : item.mime?.startsWith("video/") ? IconVideo : IconFile;
      return (
        <div className={`${box} bg-white/10`}>
          <Icon />
        </div>
      );
    }
  }
}

function subtitle(item: WireItem): string {
  switch (item.kind) {
    case "url":
      return hostOf(item.url!);
    case "text":
      return item.text!.length > 80 ? item.text!.slice(0, 80) + "…" : item.text!;
    case "contact": {
      const c = item.contact!;
      const bits = [c.phone && "phone", c.email && "email", c.instagram && "Instagram", c.linkedin && "LinkedIn", c.website && "website"].filter(Boolean);
      return bits.length ? bits.join(" · ") : "Name only";
    }
    case "location":
      return `${item.location!.lat.toFixed(4)}, ${item.location!.lng.toFixed(4)}`;
    default:
      return `${kindLabel(item)} · ${formatBytes(item.size)}`;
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
  return (
    <div className={`pop relative overflow-hidden rounded-2xl border border-line bg-panel ${dim ? "opacity-50" : ""}`}>
      <div className="flex items-center gap-3 p-3">
        <Thumb item={item} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium">
            {item.kind === "contact" ? item.contact?.name : item.kind === "file" ? item.name : item.kind === "url" ? item.name : kindLabel(item)}
          </div>
          <div className="truncate text-[13px] text-mute">{subtitle(item)}</div>
        </div>
        {right}
      </div>
      {footer && <div className="border-t border-line px-3 py-2">{footer}</div>}
      {progress != null && progress < 1 && (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/5">
          <div className="h-full bg-gradient-to-r from-accent to-accent2 transition-[width] duration-150" style={{ width: `${Math.max(2, progress * 100)}%` }} />
        </div>
      )}
    </div>
  );
}
