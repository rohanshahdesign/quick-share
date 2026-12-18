"use client";

/**
 * Bump detection and contact-edge measurement. To reject walking and shaking
 * we require the phone to have been fairly still just before the spike:
 * people bring phones together slowly, then tap.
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

/**
 * One phone's measurement of a bump: the direction of the contact in the
 * phone's own frame, how sure we are (the size of the push), and, where the
 * phone has a compass, the same direction in the world (east, north, up), so
 * the two phones can compare notes.
 */
export interface ContactReading {
  /** Unit vector toward the contact, device frame (x right, y toward top, z out of screen). */
  device: Vec3;
  /** In-plane velocity change from the impact, m/s: the bigger, the surer. */
  weight: number;
  /** Same direction in world coordinates (x east, y north, z up), if orientation is known. */
  world: Vec3 | null;
  /** Device-to-world rotation at the moment of the bump, row-major 3x3. */
  rot: number[] | null;
}

export interface BumpInfo {
  strength: number;
  /** Resolves ~0.2 s after the bump, once the whole impact has been sampled. */
  reading: Promise<ContactReading | null>;
}

export type Vec3 = { x: number; y: number; z: number };

/**
 * Platforms disagree on the sign of DeviceMotion axes (Android/Chrome follow
 * the spec; iOS historically reports them inverted). Calibrate with /?debug.
 */
const AXIS_SIGN = (() => {
  if (typeof navigator === "undefined") return 1;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ? -1 : 1;
})();

/** Device frame (x right, y up the screen) → current screen frame (x right, y down). */
export function deviceToScreen(dx: number, dy: number): { x: number; y: number } {
  let x = dx;
  let y = -dy;
  const angle = (screen.orientation?.angle ?? (window as any).orientation ?? 0) as number;
  const r = ((angle % 360) + 360) % 360;
  // angle 90 = device turned counter-clockwise (top of phone points left).
  if (r === 90) [x, y] = [y, -x];
  else if (r === 180) [x, y] = [-x, -y];
  else if (r === 270) [x, y] = [-y, x];
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
}

/** W3C DeviceOrientation rotation matrix (device → earth), row-major. */
export function rotationMatrix(alpha: number, beta: number, gamma: number): number[] {
  const d = Math.PI / 180;
  const cA = Math.cos(alpha * d), sA = Math.sin(alpha * d);
  const cB = Math.cos(beta * d), sB = Math.sin(beta * d);
  const cG = Math.cos(gamma * d), sG = Math.sin(gamma * d);
  return [
    cA * cG - sA * sB * sG, -cB * sA, cA * sG + cG * sA * sB,
    cG * sA + cA * sB * sG, cA * cB, sA * sG - cA * cG * sB,
    -cB * sG, sB, cB * cG,
  ];
}

export const mul = (m: number[], v: Vec3): Vec3 => ({
  x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
  y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
  z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
});
export const mulT = (m: number[], v: Vec3): Vec3 => ({
  x: m[0] * v.x + m[3] * v.y + m[6] * v.z,
  y: m[1] * v.x + m[4] * v.y + m[7] * v.z,
  z: m[2] * v.x + m[5] * v.y + m[8] * v.z,
});

interface Sample {
  t: number;
  x: number;
  y: number;
  z: number;
}

const PRE_QUIET = [-450, -120]; // ms before the spike: the still moment that gives us gravity
const IMPACT = [-80, 150]; // ms around the spike that we integrate
const SETTLE_MS = 170; // wait this long after the spike before measuring

/**
 * Detects the short, sharp spike you get when two phones are tapped
 * together, and measures which edge was hit.
 *
 * Direction comes from the impulse, not one sample: we integrate the whole
 * impact (gravity removed using the still moment just before it) into a net
 * velocity change. A phone that was moving toward the other is stopped; a
 * phone that was hit is shoved away from the contact. Either way the change
 * points away from the contact edge. The ringing of the impact, which fooled
 * a single-sample reading, integrates to almost nothing.
 */
export function onBump(cb: (info: BumpInfo) => void, opts: BumpOptions = {}): () => void {
  const threshold = opts.threshold ?? 13;
  const quietLevel = opts.quietLevel ?? 4.5;
  const cooldown = opts.cooldownMs ?? 1500;

  const buf: Sample[] = [];
  const mags: number[] = [];
  const grav = { x: 0, y: 0, z: 0, init: false };
  let last = 0;
  let orient: { alpha: number; beta: number; gamma: number } | null = null;

  const onOrient = (e: DeviceOrientationEvent) => {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    if (e.type === "deviceorientationabsolute" || e.absolute) orient = { alpha: e.alpha, beta: e.beta, gamma: e.gamma };
  };

  const measure = (tSpike: number): ContactReading | null => {
    const quiet = buf.filter((s) => s.t >= tSpike + PRE_QUIET[0] && s.t <= tSpike + PRE_QUIET[1]);
    const g =
      quiet.length >= 3
        ? quiet.reduce((a, s) => ({ x: a.x + s.x / quiet.length, y: a.y + s.y / quiet.length, z: a.z + s.z / quiet.length }), { x: 0, y: 0, z: 0 })
        : { x: grav.x, y: grav.y, z: grav.z };
    const win = buf.filter((s) => s.t >= tSpike + IMPACT[0] && s.t <= tSpike + IMPACT[1]);
    if (win.length < 3) return null;
    const dv = { x: 0, y: 0, z: 0 };
    for (let i = 1; i < win.length; i++) {
      const dt = Math.min(0.05, (win[i].t - win[i - 1].t) / 1000);
      dv.x += (win[i].x - g.x) * dt;
      dv.y += (win[i].y - g.y) * dt;
      dv.z += (win[i].z - g.z) * dt;
    }
    const s = AXIS_SIGN;
    // Contact is opposite to the push.
    const c = { x: -dv.x * s, y: -dv.y * s, z: -dv.z * s };
    const len = Math.hypot(c.x, c.y, c.z) || 1;
    const device = { x: c.x / len, y: c.y / len, z: c.z / len };
    const weight = Math.hypot(dv.x, dv.y);
    const rot = orient ? rotationMatrix(orient.alpha, orient.beta, orient.gamma) : null;
    return { device, weight, world: rot ? mul(rot, device) : null, rot };
  };

  const handler = (e: DeviceMotionEvent) => {
    const r = e.accelerationIncludingGravity;
    if (!r || r.x == null || r.y == null || r.z == null) return;
    const now = performance.now();
    // Raw samples: Android's fused "linear acceleration" is smoothed and lags
    // behind a sharp impact, so we remove gravity ourselves.
    buf.push({ t: now, x: r.x, y: r.y, z: r.z });
    while (buf.length && now - buf[0].t > 900) buf.shift();
    const k = grav.init ? 0.9 : 0;
    grav.x = k * grav.x + (1 - k) * r.x;
    grav.y = k * grav.y + (1 - k) * r.y;
    grav.z = k * grav.z + (1 - k) * r.z;
    grav.init = true;
    const m = Math.hypot(r.x - grav.x, r.y - grav.y, r.z - grav.z);

    if (m > threshold && now - last > cooldown && mags.length >= 8) {
      const before = mags.slice(-12, -2);
      const avg = before.reduce((a, v) => a + v, 0) / before.length;
      if (avg < quietLevel) {
        last = now;
        const reading = new Promise<ContactReading | null>((resolve) => setTimeout(() => resolve(measure(now)), SETTLE_MS));
        cb({ strength: m, reading });
      }
    }
    mags.push(m);
    if (mags.length > 30) mags.shift();
  };

  window.addEventListener("devicemotion", handler);
  window.addEventListener("deviceorientationabsolute", onOrient as EventListener);
  window.addEventListener("deviceorientation", onOrient);
  return () => {
    window.removeEventListener("devicemotion", handler);
    window.removeEventListener("deviceorientationabsolute", onOrient as EventListener);
    window.removeEventListener("deviceorientation", onOrient);
  };
}

/** A reading as sent to the other phone (plain JSON). */
export type WireReading = Pick<ContactReading, "device" | "weight" | "world">;

/**
 * Agree on where the phones touched. Returns the contact direction in this
 * phone's *screen* space, or null when it's genuinely unclear (then the wave
 * opens as a ring from the centre).
 *
 * Each phone keeps its own angle (precise: it comes straight from its own
 * accelerometer). The other phone only votes on the *sign*: seen through both
 * compasses, our contact direction should point the opposite way to theirs.
 * If the phone that took the bigger push says we have it backwards, we flip.
 * Compass error only matters past 90°, which real compasses don't reach, so a
 * poor compass can't rotate the answer onto the wrong edge.
 */
export function resolveContact(mine: ContactReading | null, theirs: WireReading | null): { x: number; y: number } | null {
  if (!mine) return null;
  const inPlane = Math.hypot(mine.device.x, mine.device.y);
  let u = inPlane >= 0.45 ? { x: mine.device.x / inPlane, y: mine.device.y / inPlane } : null;
  const canCompare = !!(mine.rot && mine.world && theirs?.world);
  if (canCompare) {
    const p = { x: theirs!.world!.x, y: theirs!.world!.y };
    const pl = Math.hypot(p.x, p.y);
    if (pl > 1e-6) {
      p.x /= pl;
      p.y /= pl;
      if (u) {
        const uw = mul(mine.rot!, { x: u.x, y: u.y, z: 0 });
        const uwl = Math.hypot(uw.x, uw.y) || 1;
        // +1: they agree with us (their contact points back at us), -1: we're backwards.
        const agree = -(uw.x * p.x + uw.y * p.y) / uwl;
        const score = mine.weight + theirs!.weight * agree;
        if (Math.abs(score) < 0.15 * (mine.weight + theirs!.weight)) return null; // a real stand-off
        if (score < 0) u = { x: -u.x, y: -u.y };
      } else if (theirs!.weight >= 0.05) {
        // Our own reading was unusable: take theirs, reversed, into our frame.
        const d = mulT(mine.rot!, { x: -p.x, y: -p.y, z: 0 });
        const dl = Math.hypot(d.x, d.y);
        u = dl >= 0.45 ? { x: d.x / dl, y: d.y / dl } : null;
      }
    }
  } else if (mine.weight < 0.05) {
    return null; // weak and nothing to check it against
  }
  return u ? deviceToScreen(u.x, u.y) : null;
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
