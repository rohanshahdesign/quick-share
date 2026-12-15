"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AddBar } from "@/components/AddBar";
import { Avatar } from "@/components/Avatar";
import { IconQr, IconScan, IconX } from "@/components/Icons";
import { InstallCard } from "@/components/InstallCard";
import { ItemCard } from "@/components/ItemCard";
import { Toaster, toast } from "@/components/Toast";
import { Wordmark } from "@/components/Wordmark";
import { BumpLobby } from "@/lib/bump";
import { tabPeerId } from "@/lib/id";
import { haptic, motionSupported, onBump, probeMotion, requestMotionPermission, type BumpInfo } from "@/lib/motion";
import { useProfile } from "@/lib/profile";
import { sweepFrom, sweepPage, warmSweep, type SweepFrom } from "@/components/liquid-glass/glass-sweep";
import { edgePoint, sideOf } from "@/lib/edge";
import { createSession } from "@/lib/sessions";
import { tray, useTray } from "@/lib/tray";

type Phase = "connecting" | "ready" | "matching" | "none" | "ambiguous" | "failed" | "paired" | "offline";
type Sensor = "unknown" | "on" | "needs-permission" | "off";
type Point = { x: number; y: number };

/** The wave's four colours, back to front: deep, vivid, light, pale (brand blue). */
const WAVE = ["#1d2f6b", "#4f74e8", "#7c9eff", "#d4deff"];

const dim = (s: ReactNode) => <span className="text-faint">{s}</span>;

export default function Home() {
  const router = useRouter();
  const items = useTray();
  const profile = useProfile();
  const [phase, setPhase] = useState<Phase>("connecting");
  const [sensor, setSensor] = useState<Sensor>("unknown");
  const [message, setMessage] = useState<string>("");
  const [debug, setDebug] = useState<BumpInfo | null>(null);
  const debugOn = useRef(false);
  const lobby = useRef<BumpLobby | null>(null);
  const orb = useRef<HTMLButtonElement>(null);
  const stopMotion = useRef<() => void>(() => {});
  useEffect(() => () => stopMotion.current(), []);
  useEffect(() => {
    debugOn.current = new URLSearchParams(location.search).has("debug");
  }, []);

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

  // Warm the sweep's shaders and the session route while idle, so the
  // first turn doesn't drop frames mid-gesture.
  useEffect(() => {
    router.prefetch("/s/warmup0000000");
    const stop = orb.current ? warmSweep(orb.current, "center") : () => {};
    return () => stop();
  }, [router]);

  /**
   * where: the edge the other phone touched (a wave from that side), or the
   * circle for an on-screen tap (a ring from under it). The page holds still
   * while we pair, then the wave gathers and turns it into the session.
   */
  const doBump = useCallback(
    async (where: { from: SweepFrom; at: Point } | "orb") => {
      const l = lobby.current;
      if (!l?.connected) return;
      haptic(12);
      setPhase("matching");
      const pairing = l.bump();
      let target = "";
      const work = pairing.then((r) => {
        if (r.type !== "paired") throw r; // the page is let go, nothing turns
        target = `/s/${r.code}`;
        router.prefetch(target);
        haptic([30, 40, 70]);
        setPhase("paired");
      });
      // The new page must be there when change resolves (it waits up to 200 ms).
      const change = () => {
        router.push(target);
        return new Promise((r) => setTimeout(r, 180));
      };
      const base = where === "orb" ? sweepFrom(orb.current!, "center") : { from: where.from, at: where.at };
      const played = sweepPage({ ...base, colors: WAVE, work, change });
      work.catch(() => {});

      const res = await pairing;
      if (res.type === "paired") {
        if (!played) router.push(`/s/${res.code}`); // no WebGL / view transitions / reduced motion
        return;
      }
      if (res.type === "failed" && res.reason === "busy") return;
      haptic([70, 40, 70]);
      setPhase(res.type);
      if (res.type === "failed") setMessage(res.reason);
      setTimeout(() => setPhase((p) => (p === res.type ? "ready" : p)), 2600);
    },
    [router],
  );

  const onPhysicalBump = useCallback(
    (info: BumpInfo) => {
      if (debugOn.current) setDebug(info);
      void doBump({ from: sideOf(info.contact), at: edgePoint(info.contact) });
    },
    [doBump],
  );

  // Accelerometer: detect the physical tap.
  useEffect(() => {
    if (!motionSupported()) {
      setSensor("off");
      return;
    }
    let off = () => {};
    let cancelled = false;
    // Android delivers motion without asking. iOS needs a permission prompt,
    // which we raise on the first tap of the circle.
    probeMotion().then((ok) => {
      if (cancelled) return;
      if (ok) {
        setSensor("on");
        off = onBump(onPhysicalBump);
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
  }, [onPhysicalBump]);

  async function tapOrb() {
    if (sensor === "needs-permission") {
      // This tap is the user gesture iOS requires; it also counts as a bump.
      const ok = await requestMotionPermission();
      setSensor(ok ? "on" : "off");
      if (ok) {
        stopMotion.current();
        stopMotion.current = onBump(onPhysicalBump);
      }
    }
    void doBump("orb");
  }

  async function showQr() {
    try {
      const s = await createSession();
      router.push(`/s/${s.code}?exp=${s.expiresAt}`);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  const status: { label: string; live: boolean; headline: ReactNode } = (() => {
    switch (phase) {
      case "connecting":
        return { label: "Warming up", live: false, headline: <>Getting {dim("ready…")}</> };
      case "matching":
        return { label: "Matching", live: true, headline: <>Finding the other {dim("phone…")}</> };
      case "paired":
        return { label: "Connected", live: true, headline: <>Connected.</> };
      case "none":
        return { label: "No match", live: false, headline: <>No match. {dim("Tap at the same moment.")}</> };
      case "ambiguous":
        return { label: "Too many phones", live: false, headline: <>Busy room. {dim("Try once more.")}</> };
      case "failed":
        return { label: "Didn't connect", live: false, headline: <>Almost. {dim(message || "Try again.")}</> };
      case "offline":
        return { label: "Offline", live: false, headline: <>Offline. {dim("Check your connection.")}</> };
      default:
        return sensor === "on"
          ? { label: "Listening for a tap", live: true, headline: <>Bring phones together, {dim("then tap.")}</> }
          : sensor === "needs-permission"
            ? { label: "Ready", live: true, headline: <>Tap the circle {dim("to begin.")}</> }
            : { label: "Ready", live: true, headline: <>Both tap the circle {dim("together.")}</> };
    }
  })();

  const orbLabel = phase === "connecting" ? "···" : phase === "matching" ? "···" : phase === "paired" ? "Linked" : items.length ? `Send ${items.length}` : "Tap";
  const failedState = phase === "none" || phase === "failed" || phase === "ambiguous";

  return (
    <>
      <div className="flex flex-1 flex-col">
        <header className="flex items-center justify-between py-2">
          <Wordmark />
          <Link href="/profile" className="btn btn-ghost py-1 pl-1 pr-3 text-[13px]" aria-label="Edit your profile">
            <Avatar name={profile.name || "?"} src={profile.avatar} size={26} />
            <span className="max-w-[120px] truncate">{profile.name || "Profile"}</span>
          </Link>
        </header>

        {/* Status + headline */}
        <section className="pt-8">
          <div className="label flex items-center gap-2" aria-live="polite">
            <span className={`h-1.5 w-1.5 rounded-full ${status.live ? "live-dot bg-signal" : "bg-faint"}`} />
            {status.label}
          </div>
          <h1 key={phase + sensor} className="rise mt-3 max-w-[340px] text-[44px] font-medium leading-[0.95] tracking-[-0.055em]">
            {status.headline}
          </h1>
        </section>

        {/* The bump target */}
        <section className="flex flex-1 items-center justify-center py-8">
          <button
            ref={orb}
            onClick={() => void tapOrb()}
            disabled={phase === "connecting" || phase === "offline" || phase === "matching" || phase === "paired"}
            aria-label="Tap to pair with a phone that taps at the same moment"
            className={`relative grid place-items-center rounded-full outline-none transition-[width,height] duration-500 ${items.length ? "h-36 w-36" : "h-44 w-44"} ${failedState ? "shake" : ""}`}
          >
            {phase !== "offline" && (
              <>
                <span className={`ring absolute inset-0 rounded-full border border-signal/30 ${phase === "matching" ? "ring-fast" : ""}`} />
                <span className={`ring ring-2 absolute inset-0 rounded-full border border-signal/20 ${phase === "matching" ? "ring-fast" : ""}`} />
                <span className={`ring ring-3 absolute inset-0 rounded-full border border-signal/12 ${phase === "matching" ? "ring-fast" : ""}`} />
              </>
            )}
            <span
              className={`absolute inset-0 rounded-full transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                phase === "paired" ? "bg-paper" : phase === "offline" ? "bg-raised" : "bg-signal"
              } ${phase === "matching" ? "scale-[0.9]" : "scale-100"}`}
            />
            <span className={`relative font-mono text-[13px] font-medium uppercase tracking-[0.14em] ${phase === "offline" ? "text-mute" : "text-ink"}`}>{orbLabel}</span>
          </button>
        </section>

        {/* Tray */}
        <section className="space-y-3">
          <InstallCard />
          <div className="flex items-baseline justify-between">
            <span className="label">{items.length ? `Tray · ${String(items.length).padStart(2, "0")}` : "Add to your tray"}</span>
            {items.length > 0 && (
              <button onClick={tray.clear} className="label !text-paper underline-offset-4 active:underline">
                Clear
              </button>
            )}
          </div>

          {items.length > 0 && (
            <div className="max-h-[30vh] space-y-2 overflow-y-auto">
              {items.map((it) => (
                <ItemCard
                  key={it.id}
                  item={it}
                  right={
                    <button onClick={() => tray.remove(it.id)} aria-label={`Remove ${it.name}`} className="grid h-9 w-9 place-items-center rounded-full text-mute active:bg-raised">
                      <IconX width={17} height={17} />
                    </button>
                  }
                />
              ))}
            </div>
          )}

          <AddBar onAdd={tray.add} />

          {!items.length && (
            <p className="text-[13px] leading-relaxed text-mute">
              Or share from any app: <span className="text-paper">Share → Tap</span>. Start empty to just swap cards.
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button onClick={showQr} className="btn btn-ghost py-3.5 text-[14px]">
              <IconQr width={17} height={17} strokeWidth={1.6} /> Show QR
            </button>
            <Link href="/scan" className="btn btn-ghost py-3.5 text-[14px]">
              <IconScan width={17} height={17} strokeWidth={1.6} /> Scan QR
            </Link>
          </div>
        </section>
      </div>

      {debug && (
        <div className="label fixed left-3 top-3 z-[80] rounded-lg bg-black/80 p-2 !normal-case !tracking-normal">
          bump {debug.strength.toFixed(1)} m/s² · contact x {debug.contact.x.toFixed(2)} y {debug.contact.y.toFixed(2)} ·{" "}
          {Math.abs(debug.contact.x) > Math.abs(debug.contact.y) ? (debug.contact.x > 0 ? "right edge" : "left edge") : debug.contact.y > 0 ? "bottom edge" : "top edge"}
        </div>
      )}
      <Toaster />
    </>
  );
}
