"use client";

import { useEffect, useRef, useState } from "react";
import { removeRipple, rippleStore, type Ripple } from "@/lib/ripple";
import { useStore } from "@/lib/store";

/**
 * Liquid-glass ripples. Each ring is a masked element with backdrop-filter, so
 * it refracts the real UI underneath it. Chromium also gets an SVG
 * displacement map for true distortion; Safari (which can't reference SVG
 * filters from backdrop-filter) gets a frosted, brightened band instead.
 */
export function LiquidLayer() {
  const ripples = useStore(rippleStore, []);
  const [displace, setDisplace] = useState(false);
  useEffect(() => {
    const ua = navigator.userAgent;
    setDisplace(/Chrome|Chromium|Edg\//.test(ua) && !/iPhone|iPad|iPod/.test(ua));
  }, []);
  return (
    <>
      <svg width="0" height="0" className="pointer-events-none absolute" aria-hidden>
        <filter id="tap-liquid" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves="2" seed="7" result="noise" />
          <feGaussianBlur in="noise" stdDeviation="2" result="soft" />
          <feDisplacementMap in="SourceGraphic" in2="soft" scale="48" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" aria-hidden>
        {ripples.map((r) => (
          <Wave key={r.id} r={r} displace={displace} />
        ))}
      </div>
    </>
  );
}

const RINGS = {
  // A slower, even wave so you can watch it roll across the UI.
  sweep: { count: 3, stagger: 150, duration: 1500, reach: 1.1, easing: "cubic-bezier(0.33, 0.0, 0.15, 1)" },
  // Quick acknowledgement at the instant of contact.
  contact: { count: 1, stagger: 0, duration: 750, reach: 0.42, easing: "cubic-bezier(0.16, 0.72, 0.12, 1)" },
};

function Wave({ r, displace }: { r: Ripple; displace: boolean }) {
  const cfg = RINGS[r.kind];
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  // Radius that reaches the farthest corner from the origin.
  const w = typeof window === "undefined" ? 400 : window.innerWidth;
  const h = typeof window === "undefined" ? 800 : window.innerHeight;
  const R = Math.hypot(Math.max(r.x, w - r.x), Math.max(r.y, h - r.y)) * cfg.reach;

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const anims = refs.current.filter(Boolean).map((el, i) => {
      const ring = Math.floor(i / 2);
      const isRim = i % 2 === 1;
      const strength = 1 - ring * 0.28;
      return el!.animate(
        [
          { transform: "scale(0.02)", opacity: isRim ? 0.9 * strength : strength },
          { opacity: isRim ? 0.55 * strength : strength, offset: 0.55 },
          { transform: "scale(1)", opacity: 0 },
        ],
        {
          duration: reduce ? 1 : cfg.duration,
          delay: reduce ? 0 : ring * cfg.stagger,
          easing: cfg.easing,
          fill: "both",
        },
      );
    });
    Promise.all(anims.map((a) => a.finished)).then(
      () => removeRipple(r.id),
      () => removeRipple(r.id),
    );
    return () => anims.forEach((a) => a.cancel());
  }, [cfg, r.id]);

  const box = { left: r.x - R, top: r.y - R, width: R * 2, height: R * 2 } as const;
  const band = "radial-gradient(circle closest-side, transparent 64%, #000 76%, #000 86%, transparent 100%)";
  const glass = displace
    ? "url(#tap-liquid) blur(0.6px) saturate(1.5) brightness(1.18)"
    : "blur(5px) saturate(1.6) brightness(1.25)";

  return (
    <>
      {Array.from({ length: cfg.count }).flatMap((_, i) => [
        <div
          key={`g${i}`}
          ref={(el) => {
            refs.current[i * 2] = el;
          }}
          className="absolute rounded-full will-change-transform"
          style={{
            ...box,
            backdropFilter: glass,
            WebkitBackdropFilter: glass,
            maskImage: band,
            WebkitMaskImage: band,
            background: "rgba(241,240,236,0.035)",
          }}
        />,
        <div
          key={`r${i}`}
          ref={(el) => {
            refs.current[i * 2 + 1] = el;
          }}
          className="absolute rounded-full will-change-transform"
          style={{
            ...box,
            // Specular rim + a faint signal-colour inner edge, like light caught in glass.
            boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.55), inset 0 0 28px rgba(255,255,255,0.10), inset 0 -2px 18px rgba(255,90,31,0.16)",
          }}
        />,
      ])}
    </>
  );
}
