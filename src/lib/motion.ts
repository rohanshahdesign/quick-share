"use client";

/**
 * Detects the short, sharp acceleration spike you get when two phones are
 * tapped together. To reject walking and shaking we require the phone to have
 * been fairly still just before the spike: people bring phones together
 * slowly, then tap.
 */

export interface BumpOptions {
  /** Spike magnitude in m/s² (gravity removed). */
  threshold?: number;
  /** Max average magnitude over the quiet window preceding the spike. */
  quietLevel?: number;
  cooldownMs?: number;
}

export function motionSupported(): boolean {
  return typeof window !== "undefined" && "DeviceMotionEvent" in window;
}

/** iOS needs an explicit permission prompt, triggered by a user gesture. */
export async function requestMotionPermission(): Promise<boolean> {
  const DME = (window as any).DeviceMotionEvent;
  if (DME && typeof DME.requestPermission === "function") {
    try {
      return (await DME.requestPermission()) === "granted";
    } catch {
      return false;
    }
  }
  return motionSupported();
}

export function onBump(cb: (strength: number) => void, opts: BumpOptions = {}): () => void {
  const threshold = opts.threshold ?? 13;
  const quietLevel = opts.quietLevel ?? 4.5;
  const cooldown = opts.cooldownMs ?? 1500;

  const history: number[] = [];
  const gravity = { x: 0, y: 0, z: 0 };
  let last = 0;

  const handler = (e: DeviceMotionEvent) => {
    let x: number, y: number, z: number;
    const a = e.acceleration;
    if (a && a.x != null && a.y != null && a.z != null) {
      x = a.x;
      y = a.y;
      z = a.z;
    } else {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null || g.y == null || g.z == null) return;
      // Low-pass to estimate gravity, high-pass to remove it.
      const k = 0.8;
      gravity.x = k * gravity.x + (1 - k) * g.x;
      gravity.y = k * gravity.y + (1 - k) * g.y;
      gravity.z = k * gravity.z + (1 - k) * g.z;
      x = g.x - gravity.x;
      y = g.y - gravity.y;
      z = g.z - gravity.z;
    }
    const m = Math.sqrt(x * x + y * y + z * z);
    const now = performance.now();

    if (m > threshold && now - last > cooldown && history.length >= 8) {
      const quiet = history.slice(-12, -2);
      const avg = quiet.reduce((s, v) => s + v, 0) / quiet.length;
      if (avg < quietLevel) {
        last = now;
        cb(m);
      }
    }
    history.push(m);
    if (history.length > 30) history.shift();
  };

  window.addEventListener("devicemotion", handler);
  return () => window.removeEventListener("devicemotion", handler);
}

/** Resolves true if the device actually delivers motion samples. */
export function probeMotion(timeoutMs = 1200): Promise<boolean> {
  return new Promise((resolve) => {
    if (!motionSupported()) return resolve(false);
    const h = (e: DeviceMotionEvent) => {
      const g = e.accelerationIncludingGravity;
      if (g && g.x != null) {
        cleanup();
        resolve(true);
      }
    };
    const t = setTimeout(() => {
      cleanup();
      resolve(false);
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(t);
      window.removeEventListener("devicemotion", h);
    };
    window.addEventListener("devicemotion", h);
  });
}

export function haptic(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
