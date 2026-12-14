"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AddBar } from "@/components/AddBar";
import { Avatar } from "@/components/Avatar";
import { IconPhones, IconQr, IconScan, IconX } from "@/components/Icons";
import { InstallCard } from "@/components/InstallCard";
import { ItemCard } from "@/components/ItemCard";
import { Toaster, toast } from "@/components/Toast";
import { BumpLobby } from "@/lib/bump";
import { tabPeerId } from "@/lib/id";
import { haptic, motionSupported, onBump, probeMotion, requestMotionPermission } from "@/lib/motion";
import { useProfile } from "@/lib/profile";
import { createSession } from "@/lib/sessions";
import { tray, useTray } from "@/lib/tray";

type Phase = "connecting" | "ready" | "matching" | "none" | "ambiguous" | "failed" | "paired" | "offline";
type Sensor = "unknown" | "on" | "needs-permission" | "off";

export default function Home() {
  const router = useRouter();
  const items = useTray();
  const profile = useProfile();
  const [phase, setPhase] = useState<Phase>("connecting");
  const [sensor, setSensor] = useState<Sensor>("unknown");
  const [message, setMessage] = useState<string>("");
  const lobby = useRef<BumpLobby | null>(null);
  const stopMotion = useRef<() => void>(() => {});
  useEffect(() => () => stopMotion.current(), []);

  // Join the bump lobby only while this screen is open.
  useEffect(() => {
    const l = new BumpLobby(tabPeerId());
    lobby.current = l;
    let cancelled = false;
    l.connect()
      .then(() => !cancelled && setPhase("ready"))
      .catch((e) => {
        if (cancelled) return;
        setPhase("offline");
        setMessage((e as Error).message);
      });
    return () => {
      cancelled = true;
      l.close();
    };
  }, []);

  const doBump = useCallback(async () => {
    const l = lobby.current;
    if (!l?.connected) return;
    haptic(15);
    setPhase("matching");
    const res = await l.bump();
    if (res.type === "paired") {
      haptic([40, 60, 80]);
      setPhase("paired");
      router.push(`/s/${res.code}`);
      return;
    }
    if (res.type === "failed" && res.reason === "busy") return;
    haptic([80, 50, 80]);
    setPhase(res.type);
    setMessage(
      res.type === "none"
        ? "No phone tapped at the same moment. Try again together."
        : res.type === "ambiguous"
          ? "Several phones tapped at once nearby. Try again."
          : res.reason,
    );
    setTimeout(() => setPhase((p) => (p === res.type ? "ready" : p)), 2600);
  }, [router]);

  // Accelerometer: detect the physical tap.
  useEffect(() => {
    if (!motionSupported()) {
      setSensor("off");
      return;
    }
    let off = () => {};
    let cancelled = false;
    // Probe first: Android Chrome delivers motion without asking. Only fall
    // back to an explicit permission button (iOS) if no samples arrive.
    probeMotion().then((ok) => {
      if (cancelled) return;
      if (ok) {
        setSensor("on");
        off = onBump(() => void doBump());
      } else {
        const DME = (window as any).DeviceMotionEvent;
        setSensor(typeof DME?.requestPermission === "function" ? "needs-permission" : "off");
      }
    });
    stopMotion.current = () => off();
    return () => {
      cancelled = true;
      off();
    };
  }, [doBump]);

  async function enableMotion() {
    if (await requestMotionPermission()) {
      setSensor("on");
      stopMotion.current();
      stopMotion.current = onBump(() => void doBump());
    } else setSensor("off");
  }

  async function showQr() {
    try {
      const s = await createSession();
      router.push(`/s/${s.code}?exp=${s.expiresAt}`);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  const headline =
    phase === "matching" || phase === "paired"
      ? "Connecting…"
      : phase === "none" || phase === "ambiguous" || phase === "failed" || phase === "offline"
        ? message
        : sensor === "on"
          ? "Hold phones together and tap them"
          : "Both tap the circle at the same moment";

  return (
    <>
      <header className="flex items-center justify-between py-2">
        <div className="text-2xl font-bold tracking-tight">
          <span className="grad-text">tap</span>
        </div>
        <Link href="/profile" className="flex items-center gap-2 rounded-full border border-line bg-panel py-1 pl-1 pr-3 text-sm" aria-label="Edit your profile">
          <Avatar name={profile.name || "?"} src={profile.avatar} size={28} />
          <span className="max-w-[120px] truncate">{profile.name || "Profile"}</span>
        </Link>
      </header>

      {/* The orb: tap target and live status of the bump lobby */}
      <section className="flex flex-1 flex-col items-center justify-center py-4">
        <button
          onClick={() => void doBump()}
          disabled={phase === "connecting" || phase === "offline" || phase === "matching"}
          aria-label="Tap to pair with a phone that taps at the same moment"
          className={`relative grid place-items-center transition-all duration-300 ${items.length ? "h-44 w-44" : "h-56 w-56"} rounded-full outline-none ${phase === "none" || phase === "failed" || phase === "ambiguous" ? "shake" : ""}`}
        >
          {phase !== "offline" && (
            <>
              <span className={`ring absolute inset-0 rounded-full border border-accent/60 ${phase === "matching" ? "ring-fast" : ""}`} />
              <span className={`ring ring-2 absolute inset-0 rounded-full border border-accent2/50 ${phase === "matching" ? "ring-fast" : ""}`} />
              <span className={`ring ring-3 absolute inset-0 rounded-full border border-accent/40 ${phase === "matching" ? "ring-fast" : ""}`} />
            </>
          )}
          <span
            className={`breathe absolute inset-6 rounded-full bg-gradient-to-br shadow-[0_0_80px_-10px] transition-all duration-300 ${
              phase === "paired"
                ? "from-emerald-400 to-cyan-400 shadow-emerald-400/60"
                : phase === "offline"
                  ? "from-neutral-700 to-neutral-800 shadow-transparent"
                  : "from-accent to-accent2 shadow-accent/50"
            } ${phase === "matching" ? "scale-90" : ""}`}
          />
          <span className="relative flex flex-col items-center text-white">
            <IconPhones width={44} height={44} strokeWidth={1.6} />
            <span className="mt-2 text-sm font-semibold">
              {phase === "connecting" ? "Getting ready" : phase === "matching" ? "Finding…" : items.length ? `Share ${items.length}` : "Tap to connect"}
            </span>
          </span>
        </button>

        <p className="mt-6 min-h-[3rem] max-w-[280px] text-center text-[15px] text-white/80" aria-live="polite">
          {headline}
        </p>

        {sensor === "needs-permission" && (
          <button onClick={enableMotion} className="mt-1 rounded-full border border-line bg-panel px-4 py-2 text-sm">
            Enable tap detection
          </button>
        )}
      </section>

      {/* Tray */}
      <section className="space-y-3">
        <InstallCard />
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-mute">
            {items.length ? `Ready to share · ${items.length}` : "What do you want to share?"}
          </h2>
          {items.length > 0 && (
            <button onClick={tray.clear} className="text-sm text-mute">
              Clear
            </button>
          )}
        </div>

        {items.length > 0 && (
          <div className="max-h-[32vh] space-y-2 overflow-y-auto">
            {items.map((it) => (
              <ItemCard
                key={it.id}
                item={it}
                right={
                  <button onClick={() => tray.remove(it.id)} aria-label={`Remove ${it.name}`} className="grid h-9 w-9 place-items-center rounded-full text-mute active:bg-white/10">
                    <IconX width={18} height={18} />
                  </button>
                }
              />
            ))}
          </div>
        )}

        <AddBar onAdd={tray.add} />

        {!items.length && (
          <p className="text-[13px] leading-relaxed text-mute">
            Tip: install Tap, then use <span className="text-white/80">Share → Tap</span> from Instagram, Chrome or Photos to drop anything straight in here. Or start empty and just exchange cards.
          </p>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button onClick={showQr} className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-panel py-3.5 text-sm font-medium active:scale-[0.98]">
            <IconQr width={18} height={18} /> Show QR
          </button>
          <Link href="/scan" className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-panel py-3.5 text-sm font-medium active:scale-[0.98]">
            <IconScan width={18} height={18} /> Scan QR
          </Link>
        </div>
      </section>
      <Toaster />
    </>
  );
}
