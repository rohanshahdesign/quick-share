"use client";

import jsQR from "jsqr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { IconArrowLeft } from "@/components/Icons";
import { isValidCode } from "@/lib/id";
import { haptic } from "@/lib/motion";

function codeFrom(text: string): string | null {
  try {
    const u = new URL(text);
    const m = u.pathname.match(/^\/j\/([A-Za-z0-9]+)$/);
    if (m && isValidCode(m[1])) return m[1];
  } catch {
    if (isValidCode(text.trim())) return text.trim();
  }
  return null;
}

export default function Scan() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const Detector = (window as any).BarcodeDetector;
    const detector = Detector ? new Detector({ formats: ["qr_code"] }) : null;

    const found = (text: string) => {
      const code = codeFrom(text);
      if (!code) {
        setHint("That QR code isn't a Tap session");
        return false;
      }
      stopped = true;
      haptic(30);
      router.replace(`/j/${code}`);
      return true;
    };

    const tick = async () => {
      if (stopped) return;
      const v = video.current;
      if (v && v.readyState >= 2) {
        try {
          if (detector) {
            const codes = await detector.detect(v);
            if (codes[0] && found(codes[0].rawValue)) return;
          } else {
            const w = 480;
            const h = Math.round((v.videoHeight / v.videoWidth) * w) || 480;
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(v, 0, 0, w, h);
            const res = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
            if (res && found(res.data)) return;
          }
        } catch {
          /* frame not ready */
        }
      }
      raf = requestAnimationFrame(() => void tick());
    };

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((s) => {
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
        void tick();
      })
      .catch(() => setError("Camera access was blocked. You can also scan the code with your phone's camera app."));
    if (!navigator.mediaDevices) setError("This browser can't use the camera here. Use your phone's camera app to scan instead.");

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [router]);

  return (
    <>
      <header className="flex items-center gap-3 py-2">
        <Link href="/" className="btn btn-ghost h-10 w-10" aria-label="Back">
          <IconArrowLeft />
        </Link>
        <span className="label">Scan</span>
      </header>
      <h1 className="mt-6 text-[40px] font-medium leading-[0.95] tracking-[-0.055em]">
        Point at <em className="font-serif font-normal">their</em> code.
      </h1>
      <div className="relative mt-7 aspect-square w-full overflow-hidden rounded-[28px] bg-black ring-1 ring-line">
        <video ref={video} playsInline muted className="h-full w-full object-cover" />
        <div className="pointer-events-none absolute inset-10 rounded-[22px] ring-1 ring-paper/80 shadow-[0_0_0_999px_rgba(10,10,10,0.45)]" />
        {error && <p className="absolute inset-0 grid place-items-center p-8 text-center text-[15px] text-paper">{error}</p>}
      </div>
      <p className="label mt-4 text-center" aria-live="polite">
        {hint ?? "Looking for a Tap code"}
      </p>
    </>
  );
}
