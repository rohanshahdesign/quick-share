"use client";

import { resolveContact, type ContactReading, type WireReading } from "./motion";
import { createSession, joinSession } from "./sessions";
import { openChannel, type SignalChannel } from "./signal";

/**
 * Pairs two devices that "bumped" at the same moment, like the classic Bump
 * app. Each device broadcasts a bump to a lobby channel with self-echo on.
 * Both our own echo and the other phone's bump travel through the same relay,
 * so comparing their *arrival* times on our clock avoids any clock skew
 * between phones.
 *
 * Only random per-tab ids go into the lobby: no names, no locations. You are
 * only in the lobby while the bump screen is open.
 */

const WINDOW_MS = 700; // two bumps closer than this count as one tap
const SETTLE_MS = 750; // wait for late arrivals before deciding
const HANDSHAKE_MS = 4000;

export type BumpOutcome =
  /** contact: where the phones touched, in this phone's screen space; null if unclear. */
  | { type: "paired"; code: string; role: "host" | "guest"; contact: { x: number; y: number } | null; mine: ContactReading | null; theirs: WireReading | null }
  | { type: "none" }
  | { type: "ambiguous" }
  | { type: "failed"; reason: string };

interface BumpMsg {
  from: string;
  nonce: string;
}

interface PairMsg {
  from: string;
  to: string;
  code: string;
  reading: WireReading | null;
}

interface AckMsg {
  from: string;
  to: string;
  reading: WireReading | null;
}

const wireOf = (r: ContactReading | null): WireReading | null => (r ? { device: r.device, weight: r.weight, world: r.world } : null);

export class BumpLobby {
  private channel: SignalChannel | null = null;
  private recent: { from: string; nonce: string; at: number }[] = [];
  private echoWaiters = new Map<string, (at: number) => void>();
  private pairWaiters = new Map<string, (msg: PairMsg) => void>();
  private ackWaiters = new Map<string, (msg: AckMsg) => void>();
  private busy = false;

  constructor(private peerId: string) {}

  async connect() {
    this.channel = await openChannel("bump-lobby", { self: true });
    this.channel.on("bump", (m: BumpMsg) => {
      const at = performance.now();
      if (m.from === this.peerId) {
        this.echoWaiters.get(m.nonce)?.(at);
        return;
      }
      this.recent.push({ ...m, at });
      this.recent = this.recent.filter((r) => at - r.at < 5000);
    });
    this.channel.on("pair", (m: PairMsg) => {
      if (m.to === this.peerId) this.pairWaiters.get(m.from)?.(m);
    });
    this.channel.on("pair-ack", (m: AckMsg) => {
      if (m.to === this.peerId) this.ackWaiters.get(m.from)?.(m);
    });
  }

  close() {
    this.channel?.close();
    this.channel = null;
  }

  get connected() {
    return !!this.channel;
  }

  /** reading: this phone's measurement of the impact (null for an on-screen tap). */
  async bump(readingP: Promise<ContactReading | null> | null = null): Promise<BumpOutcome> {
    if (!this.channel) return { type: "failed", reason: "Not connected" };
    if (this.busy) return { type: "failed", reason: "busy" };
    this.busy = true;
    try {
      const nonce = Math.random().toString(36).slice(2);
      const echoAt = await new Promise<number>((resolve) => {
        const fallback = setTimeout(() => resolve(performance.now()), 1500);
        this.echoWaiters.set(nonce, (at) => {
          clearTimeout(fallback);
          resolve(at);
        });
        this.channel!.send("bump", { from: this.peerId, nonce } satisfies BumpMsg);
      });
      this.echoWaiters.delete(nonce);

      await sleep(SETTLE_MS);

      const candidates = new Map<string, number>();
      for (const r of this.recent) {
        if (Math.abs(r.at - echoAt) <= WINDOW_MS) candidates.set(r.from, r.at);
      }
      if (candidates.size === 0) return { type: "none" };
      if (candidates.size > 1) return { type: "ambiguous" };

      const partner = [...candidates.keys()][0];
      // Consume so a later bump doesn't match the same event again.
      this.recent = this.recent.filter((r) => r.from !== partner);

      // The reading is ready long before this (it needs ~0.2 s; we settled 0.75 s).
      const reading = readingP ? await readingP : null;
      // Deterministic roles: the lower id hosts the session.
      return this.peerId < partner ? await this.host(partner, reading) : await this.guest(partner, reading);
    } finally {
      this.busy = false;
    }
  }

  private async host(partner: string, reading: ContactReading | null): Promise<BumpOutcome> {
    const { code } = await createSession();
    const acked = new Promise<AckMsg | null>((resolve) => {
      const t = setTimeout(() => resolve(null), HANDSHAKE_MS);
      this.ackWaiters.set(partner, (m) => {
        clearTimeout(t);
        resolve(m);
      });
    });
    // Repeat the offer a few times in case the guest is a beat behind.
    const msg: PairMsg = { from: this.peerId, to: partner, code, reading: wireOf(reading) };
    this.channel!.send("pair", msg);
    const resend = setInterval(() => this.channel?.send("pair", msg), 600);
    const ack = await acked;
    clearInterval(resend);
    this.ackWaiters.delete(partner);
    if (!ack) return { type: "failed", reason: "The other phone didn't respond" };
    return { type: "paired", code, role: "host", contact: resolveContact(reading, ack.reading), mine: reading, theirs: ack.reading };
  }

  private async guest(partner: string, reading: ContactReading | null): Promise<BumpOutcome> {
    const msg = await new Promise<PairMsg | null>((resolve) => {
      const t = setTimeout(() => resolve(null), HANDSHAKE_MS);
      this.pairWaiters.set(partner, (m) => {
        clearTimeout(t);
        resolve(m);
      });
    });
    this.pairWaiters.delete(partner);
    if (!msg) return { type: "failed", reason: "The other phone didn't respond" };
    const res = await joinSession(msg.code);
    if (res !== "ok") return { type: "failed", reason: `Session ${res}` };
    this.channel!.send("pair-ack", { from: this.peerId, to: partner, reading: wireOf(reading) } satisfies AckMsg);
    return { type: "paired", code: msg.code, role: "guest", contact: resolveContact(reading, msg.reading), mine: reading, theirs: msg.reading };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
