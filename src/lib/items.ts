"use client";

import { randomToken } from "./id";
import { MAX_FILE_BYTES } from "./config";
import type { ContactCard, GeoPoint, ShareItem, WireItem } from "./types";

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;

export function extractUrl(text: string): string | null {
  const m = text.match(URL_RE);
  return m ? m[0].replace(/[),.;!?]+$/, "") : null;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Recognises well-known sources so links get a friendly label. */
export function linkSource(url: string): { label: string; tone: string } {
  const h = hostOf(url);
  if (/instagram\.com$/.test(h)) return { label: /\/reel/.test(url) ? "Instagram reel" : "Instagram post", tone: "from-pink-500 to-orange-400" };
  if (/(youtube\.com|youtu\.be)$/.test(h)) return { label: "YouTube", tone: "from-red-600 to-red-400" };
  if (/(twitter\.com|x\.com)$/.test(h)) return { label: "Post on X", tone: "from-neutral-700 to-neutral-500" };
  if (/tiktok\.com$/.test(h)) return { label: "TikTok", tone: "from-cyan-400 to-pink-500" };
  if (/spotify\.com$/.test(h)) return { label: "Spotify", tone: "from-green-600 to-green-400" };
  if (/linkedin\.com$/.test(h)) return { label: "LinkedIn", tone: "from-sky-700 to-sky-500" };
  if (/(maps\.google\.|google\.[a-z.]+\/maps|maps\.app\.goo\.gl)/.test(url)) return { label: "Place", tone: "from-emerald-600 to-lime-400" };
  return { label: h, tone: "from-violet-600 to-indigo-500" };
}

/** Turns arbitrary shared text (e.g. from Instagram's share sheet) into an item. */
export function itemFromText(text: string, title?: string): ShareItem | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const url = extractUrl(trimmed);
  if (url && trimmed.length < url.length + 120) {
    const leftover = trimmed.replace(url, "").trim();
    return { id: randomToken(10), kind: "url", url, name: title?.trim() || leftover || linkSource(url).label };
  }
  return { id: randomToken(10), kind: "text", text: trimmed, name: title?.trim() || trimmed.slice(0, 60) };
}

export function contactItem(card: ContactCard): ShareItem {
  return { id: randomToken(10), kind: "contact", name: card.name, contact: card };
}

export function locationItem(p: GeoPoint): ShareItem {
  return { id: randomToken(10), kind: "location", name: "My location", location: p };
}

export function mapsUrl(p: GeoPoint) {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
}

export function getLocation(): Promise<GeoPoint> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location isn't available on this device"));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) => reject(new Error(err.code === 1 ? "Location permission was denied" : "Couldn't get your location")),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
}

export interface FileRejection {
  name: string;
  reason: string;
}

export async function itemsFromFiles(files: FileList | File[]): Promise<{ items: ShareItem[]; rejected: FileRejection[] }> {
  const items: ShareItem[] = [];
  const rejected: FileRejection[] = [];
  for (const file of Array.from(files)) {
    if (file.size === 0) {
      rejected.push({ name: file.name, reason: "File is empty" });
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      rejected.push({ name: file.name, reason: `Larger than ${formatBytes(MAX_FILE_BYTES)}` });
      continue;
    }
    items.push({
      id: randomToken(10),
      kind: "file",
      name: file.name || "file",
      size: file.size,
      mime: file.type || "application/octet-stream",
      file,
      preview: await makePreview(file).catch(() => undefined),
    });
  }
  return { items, rejected };
}

/** Small JPEG thumbnail so the receiver can see what's coming before accepting. */
async function makePreview(file: File): Promise<string | undefined> {
  const max = 240;
  let source: CanvasImageSource & { width?: number; height?: number };
  let w: number, h: number;
  if (file.type.startsWith("image/")) {
    const bmp = await createImageBitmap(file);
    source = bmp;
    w = bmp.width;
    h = bmp.height;
  } else if (file.type.startsWith("video/")) {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    const url = URL.createObjectURL(file);
    video.src = url;
    await new Promise<void>((res, rej) => {
      video.onloadeddata = () => res();
      video.onerror = () => rej(new Error("video"));
      setTimeout(() => rej(new Error("timeout")), 3000);
    });
    video.currentTime = Math.min(1, (video.duration || 0) / 3);
    await new Promise<void>((res) => {
      video.onseeked = () => res();
      setTimeout(res, 1500);
    });
    source = video;
    w = video.videoWidth;
    h = video.videoHeight;
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } else return undefined;
  if (!w || !h) return undefined;
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.7);
}

export function formatBytes(n?: number): string {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function kindLabel(item: WireItem): string {
  switch (item.kind) {
    case "url":
      return linkSource(item.url!).label;
    case "text":
      return "Text";
    case "contact":
      return "Contact card";
    case "location":
      return "Location";
    case "file":
      if (item.mime?.startsWith("image/")) return "Photo";
      if (item.mime?.startsWith("video/")) return "Video";
      if (item.mime?.startsWith("audio/")) return "Audio";
      if (item.mime === "application/pdf") return "PDF";
      return "File";
  }
}

export function handleUrl(kind: "instagram" | "linkedin", v: string): string {
  if (!v) return v;
  if (/^https?:\/\//.test(v)) return v;
  const handle = v.replace(/^@/, "");
  return kind === "instagram" ? `https://instagram.com/${handle}` : `https://www.linkedin.com/in/${handle}`;
}

export function safeHref(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** vCard 3.0 so Android's Contacts app can import it in one tap. */
export function toVCard(c: ContactCard): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (m) => `\\${m}`);
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${esc(c.name)}`, `N:${esc(c.name)};;;;`];
  if (c.phone) lines.push(`TEL;TYPE=CELL:${esc(c.phone)}`);
  if (c.email) lines.push(`EMAIL:${esc(c.email)}`);
  if (c.website) lines.push(`URL:${esc(c.website)}`);
  if (c.instagram) lines.push(`X-SOCIALPROFILE;TYPE=instagram:${esc(handleUrl("instagram", c.instagram))}`, `URL;TYPE=Instagram:${esc(handleUrl("instagram", c.instagram))}`);
  if (c.linkedin) lines.push(`X-SOCIALPROFILE;TYPE=linkedin:${esc(handleUrl("linkedin", c.linkedin))}`, `URL;TYPE=LinkedIn:${esc(handleUrl("linkedin", c.linkedin))}`);
  for (const l of c.links ?? []) lines.push(`URL;TYPE=${esc(l.label || "Link")}:${esc(l.url)}`);
  if (c.avatar?.startsWith("data:image/jpeg;base64,")) lines.push(`PHOTO;ENCODING=b;TYPE=JPEG:${c.avatar.split(",")[1]}`);
  lines.push("END:VCARD");
  return lines.join("\r\n");
}
