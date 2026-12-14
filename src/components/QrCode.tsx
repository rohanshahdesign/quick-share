"use client";

import { useEffect, useRef } from "react";
import QRCode from "qrcode";

export function QrCode({ value, size = 240 }: { value: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current)
      void QRCode.toCanvas(ref.current, value, {
        width: size,
        margin: 1,
        errorCorrectionLevel: "M",
        color: { dark: "#07070b", light: "#ffffff" },
      });
  }, [value, size]);
  return <canvas ref={ref} width={size} height={size} className="rounded-2xl" aria-label="QR code to join this session" />;
}
