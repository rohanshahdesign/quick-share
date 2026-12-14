"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { itemFromText, itemsFromFiles } from "@/lib/items";
import { tray } from "@/lib/tray";
import type { ShareItem } from "@/lib/types";

/**
 * Landing page for Android's share sheet. The service worker stashes shared
 * files in Cache Storage; links and text arrive as query params. Everything
 * goes into the tray and we head to the bump screen.
 */
export default function ShareTarget() {
  const router = useRouter();

  useEffect(() => {
    (async () => {
      const q = new URLSearchParams(location.search);
      const items: ShareItem[] = [];
      const title = q.get("title") ?? undefined;
      // Instagram and others put the link inside `text`; Chrome uses `url`.
      const combined = [q.get("url"), q.get("text")].filter(Boolean).join(" ");
      const fromText = combined ? itemFromText(combined, title) : null;
      if (fromText) items.push(fromText);

      const n = Number(q.get("files") || 0);
      if (n && "caches" in window) {
        const cache = await caches.open("tap-share-target");
        const files: File[] = [];
        for (let i = 0; i < n; i++) {
          const res = await cache.match(`/__shared/${i}`);
          if (!res) continue;
          const blob = await res.blob();
          files.push(
            new File([blob], decodeURIComponent(res.headers.get("x-name") || `shared-${i}`), {
              type: res.headers.get("content-type") || blob.type,
              lastModified: Number(res.headers.get("x-modified")) || Date.now(),
            }),
          );
          await cache.delete(`/__shared/${i}`);
        }
        items.push(...(await itemsFromFiles(files)).items);
      }
      tray.add(items);
      router.replace("/");
    })();
  }, [router]);

  return (
    <div className="flex flex-1 items-center justify-center text-white/70">Adding to your tray…</div>
  );
}
