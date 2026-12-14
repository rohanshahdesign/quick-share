"use client";

import { useEffect } from "react";
import { dismissInstall, initInstall, promptInstall, useInstall } from "@/lib/install";
import { IconX } from "./Icons";

/** iOS share glyph, so the instruction matches what people see in Safari. */
const IosShare = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline -mt-1" aria-label="Share">
    <path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
  </svg>
);

export function InstallCard() {
  const s = useInstall();
  useEffect(() => initInstall(), []);
  if (!s.ready || s.installed || !s.reason || s.mode === "none") return null;

  const title = s.reason === "paste" ? "Skip the copy-paste" : "Get Tap on your home screen";
  const body =
    s.mode === "ios"
      ? "Open it in one tap next time, full screen like an app."
      : "Then share straight from Instagram, Chrome or Photos: Share → Tap.";

  return (
    <div className="pop relative rounded-2xl border border-accent/40 bg-gradient-to-br from-accent/15 to-accent2/10 p-4 pr-10" role="region" aria-label="Install Tap">
      <button onClick={dismissInstall} className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full text-mute active:bg-white/10" aria-label="Not now">
        <IconX width={16} height={16} />
      </button>
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" className="h-10 w-10 shrink-0 rounded-xl" />
        <div className="min-w-0">
          <div className="text-[15px] font-semibold">{title}</div>
          <p className="mt-0.5 text-[13px] leading-snug text-white/75">{body}</p>
          {s.mode === "prompt" && (
            <button onClick={() => void promptInstall()} className="mt-3 rounded-full bg-white px-4 py-2 text-[14px] font-semibold text-black active:scale-[0.97]">
              Install
            </button>
          )}
          {s.mode === "ios" && (
            <p className="mt-2 text-[13px] text-white/90">
              Tap <IosShare /> in Safari, then <span className="font-semibold">Add to Home Screen</span>.
            </p>
          )}
          {s.mode === "firefox" && (
            <p className="mt-2 text-[13px] text-white/90">
              Open the <span className="font-semibold">⋮ menu</span>, then <span className="font-semibold">Install</span>.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
