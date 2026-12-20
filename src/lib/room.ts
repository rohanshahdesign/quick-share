"use client";

import { INACTIVITY_MS, iceServers } from "./config";
import { openChannel, type SignalChannel } from "./signal";
import { canReceive, cleanupReceived, openSink, type Sink } from "./sink";
import type { PeerMeta, SessionStatus, ShareItem, Transfer, WireItem } from "./types";

/**
 * A two-person sharing room. Signalling (presence, SDP, ICE) goes over the
 * realtime channel; content goes over a WebRTC data channel, device to device.
 *
 * Wire protocol on the data channel (JSON strings, plus binary chunks):
 *   offer     { items: WireItem[] }          sender proposes items
 *   decide    { accept: id[], reject: id[] } receiver's consent
 *   start     { id }                         following binary frames belong to id
 *   end       { id }
 *   received  { id }                         receiver confirms completion
 *   abort     { id }
 * Small, non-file items (links, text, contact cards, locations) are complete
 * in their metadata. If the direct connection can't be made, those can still
 * be relayed over signalling; files need the direct channel.
 */

/** Largest message we send; Chrome's SCTP takes 256 KB, others more. */
const MAX_CHUNK = 256 * 1024;
// Chrome closes a data channel whose send queue passes 16 MB: stay well under.
const HIGH_WATER = 8 * 1024 * 1024;
const LOW_WATER = 2 * 1024 * 1024;
const RELAY_AFTER_MS = 12000;
/** How long the other phone may be missing from presence before we give up on it. */
const AWAY_GRACE_MS = 60000;
/** How long an ICE "disconnected" may last before we renegotiate the route. */
const ICE_RESTART_AFTER_MS = 3000;

export interface RoomSnapshot {
  status: SessionStatus;
  me: PeerMeta;
  peer: PeerMeta | null;
  transfers: Transfer[];
  direct: boolean; // data channel open
  relay: boolean; // falling back to signalling relay for small items
  /** The other phone dropped off presence (backgrounded, network handoff); link may still be fine. */
  away: boolean;
  /** We had a direct link and are getting it back. */
  reconnecting: boolean;
  /** How the direct link travels: through the local router, across the internet, or a TURN relay. */
  route: "local" | "internet" | "relay" | null;
  error?: string;
}

type Msg =
  | { t: "offer"; items: WireItem[] }
  | { t: "decide"; accept: string[]; reject: string[] }
  | { t: "start"; id: string }
  | { t: "end"; id: string }
  | { t: "received"; id: string }
  | { t: "abort"; id: string; reason?: string };

interface SignalMsg {
  from: string;
  to: string;
  /** Polite side asks the offering side to renegotiate the route. */
  restart?: boolean;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export class Room {
  private channel: SignalChannel | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private listeners = new Set<() => void>();
  private snap: RoomSnapshot;
  private outgoing = new Map<string, ShareItem>();
  private sendQueue: string[] = [];
  private sending = false;
  private incoming: { id: string; sink: Sink; bytes: number; t0: number } | null = null;
  /** Outgoing files the receiver told us to stop sending. */
  private cancelled = new Set<string>();
  /** Prefix for this room's received files on disk, so leaving cleans them up. */
  private readonly filePrefix = `${Date.now().toString(36)}-`;
  private pendingIce: RTCIceCandidateInit[] = [];
  /** Signals that arrived before we noticed the peer in presence. */
  private early: SignalMsg[] = [];
  private relayTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private awayTimer: ReturnType<typeof setTimeout> | null = null;
  private iceTimer: ReturnType<typeof setTimeout> | null = null;
  private everDirect = false;
  /** Outgoing files the receiver accepted: resent by themselves after a reconnect. */
  private accepted = new Set<string>();
  private onVisible = () => {
    if (document.visibilityState !== "visible" || this.closed) return;
    // Back in the foreground: make sure the room still sees us, and the link is up.
    this.channel?.track(this.snap.me);
    if (this.snap.peer && !this.snap.away && (!this.pc || ["failed", "closed"].includes(this.pc.connectionState))) this.restartPeer();
  };

  constructor(
    public readonly code: string,
    me: Omit<PeerMeta, "joinedAt">,
  ) {
    this.snap = {
      status: "creating",
      me: { ...me, joinedAt: Date.now() },
      peer: null,
      transfers: [],
      direct: false,
      relay: false,
      away: false,
      reconnecting: false,
      route: null,
    };
  }

  // ---- store plumbing (useSyncExternalStore) ----
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.snap;
  private set(patch: Partial<RoomSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.snap.status = this.deriveStatus(this.snap);
    this.listeners.forEach((l) => l());
  }
  private deriveStatus(s: RoomSnapshot): SessionStatus {
    if (["expired", "full", "error", "creating"].includes(s.status)) return s.status;
    if (!s.peer) return s.transfers.length ? "disconnected" : "waiting";
    if (s.reconnecting && !s.direct) return "reconnecting";
    if (!s.direct && !s.relay) return "connecting";
    if (s.transfers.some((t) => t.status === "transferring" || t.status === "queued")) return "transferring";
    if (s.transfers.length && s.transfers.every((t) => ["done", "rejected", "failed"].includes(t.status))) return "completed";
    return "connected";
  }
  private updateTransfer(id: string, dir: "in" | "out", patch: Partial<Transfer>) {
    this.set({
      transfers: this.snap.transfers.map((t) => (t.item.id === id && t.direction === dir ? { ...t, ...patch } : t)),
    });
  }

  // ---- lifecycle ----
  async join() {
    try {
      this.channel = await openChannel(`room:${this.code}`, { presenceKey: this.snap.me.peerId });
    } catch (e) {
      this.set({ status: "error", error: (e as Error).message });
      return;
    }
    if (this.closed) return this.channel.close();
    this.channel.onPresence((peers) => this.onPresence(peers));
    this.channel.on("signal", (m) => this.onSignal(m));
    this.channel.on("relay", (m: { to: string; msg: Msg }) => {
      if (m.to === this.snap.me.peerId) this.onMessage(m.msg);
    });
    this.set({ status: "waiting" });
    this.channel.track(this.snap.me);
    document.addEventListener("visibilitychange", this.onVisible);
    this.touch();
  }

  leave() {
    this.closed = true;
    document.removeEventListener("visibilitychange", this.onVisible);
    this.clearAway();
    this.teardownPeer();
    this.channel?.close();
    this.channel = null;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    for (const t of this.snap.transfers) if (t.blobUrl) URL.revokeObjectURL(t.blobUrl);
    this.incoming?.sink.abort();
    void cleanupReceived(this.filePrefix);
  }

  private touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.teardownPeer();
      this.channel?.close();
      this.channel = null;
      this.set({ status: "expired", peer: null });
    }, INACTIVITY_MS);
  }

  private onPresence(all: PeerMeta[]) {
    const me = this.snap.me.peerId;
    const sorted = [...all].sort((a, b) => a.joinedAt - b.joinedAt || a.peerId.localeCompare(b.peerId));
    const firstTwo = sorted.slice(0, 2).map((p) => p.peerId);
    if (sorted.length > 2 && !firstTwo.includes(me)) {
      // Rooms are strictly two-person; late arrivals are turned away.
      this.set({ status: "full" });
      this.leave();
      return;
    }
    const other = sorted.find((p) => p.peerId !== me && firstTwo.includes(p.peerId)) ?? null;
    const prev = this.snap.peer;

    // Presence only tells us who is in the room. It blips whenever a phone is
    // backgrounded (Open/Save, the photo picker) or switches networks, so it
    // must never tear down a direct link that is still working.
    if (!other) {
      if (prev && !this.snap.away) {
        this.set({ away: true });
        this.awayTimer = setTimeout(() => this.giveUpOnPeer(), AWAY_GRACE_MS);
      }
      return;
    }
    if (prev && other.peerId === prev.peerId && other.joinedAt === prev.joinedAt) {
      if (this.snap.away) {
        this.clearAway();
        this.set({ away: false });
        if (!this.pc || ["failed", "closed"].includes(this.pc.connectionState)) this.restartPeer();
      }
      return;
    }
    // A different phone, or the same one after a reload: start a fresh link.
    this.clearAway();
    if (prev) this.teardownPeer();
    this.set({ peer: other, away: false, reconnecting: false });
    this.startPeer(other);
  }

  private clearAway() {
    if (this.awayTimer) clearTimeout(this.awayTimer);
    this.awayTimer = null;
  }

  /** Gone from presence for a long time: only now do we let the link go, if it's down too. */
  private giveUpOnPeer() {
    this.awayTimer = null;
    if (this.pc?.connectionState === "connected") {
      this.awayTimer = setTimeout(() => this.giveUpOnPeer(), AWAY_GRACE_MS);
      return;
    }
    this.teardownPeer();
    this.set({ peer: null, away: false, reconnecting: false });
  }

  /** Same phone, link lost: build a new one (the offering side sends a new offer). */
  private restartPeer() {
    const peer = this.snap.peer;
    if (!peer || this.closed) return;
    this.teardownPeer();
    this.set({ reconnecting: this.everDirect });
    this.startPeer(peer);
  }

  /** Renegotiate the network route without dropping the data channel. */
  private async iceRestart() {
    const pc = this.pc;
    if (!pc || pc.signalingState === "closed") return;
    if (this.polite) {
      this.signal({ restart: true });
      return;
    }
    try {
      await pc.setLocalDescription(await pc.createOffer({ iceRestart: true }));
      this.signal({ sdp: pc.localDescription?.toJSON() });
    } catch (e) {
      console.warn("ice restart failed", e);
    }
  }

  // ---- WebRTC ----
  private get polite() {
    return !!this.snap.peer && this.snap.me.peerId > this.snap.peer.peerId;
  }

  private startPeer(other: PeerMeta) {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    this.pc = pc;
    this.pendingIce = [];
    pc.onicecandidate = (e) => {
      if (e.candidate) this.signal({ candidate: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const st = pc.connectionState;
      if (this.iceTimer) clearTimeout(this.iceTimer);
      this.iceTimer = null;
      if (st === "connected") {
        if (this.dc?.readyState === "open") this.set({ direct: true, reconnecting: false });
        void this.checkRoute();
      } else if (st === "disconnected") {
        // Often recovers by itself (a brief Wi-Fi blip); if not, find a new route.
        this.iceTimer = setTimeout(() => {
          if (this.pc === pc && pc.connectionState === "disconnected") {
            this.set({ reconnecting: true });
            void this.iceRestart();
          }
        }, ICE_RESTART_AFTER_MS);
      } else if (st === "failed") {
        if (this.everDirect) {
          this.set({ reconnecting: true });
          void this.iceRestart();
        } else this.enableRelay();
      }
    };
    pc.ondatachannel = (e) => this.attachChannel(e.channel);

    if (!this.polite) {
      // Impolite side (lower id) opens the channel and makes the offer.
      this.attachChannel(pc.createDataChannel("share", { ordered: true }));
      void (async () => {
        await pc.setLocalDescription(await pc.createOffer());
        this.signal({ sdp: pc.localDescription?.toJSON() });
      })();
    }
    this.relayTimer = setTimeout(() => {
      if (!this.snap.direct) this.enableRelay();
    }, RELAY_AFTER_MS);
    const early = this.early.filter((m) => m.from === other.peerId);
    this.early = [];
    void (async () => {
      for (const m of early) await this.onSignal(m);
    })();
  }

  private enableRelay() {
    if (!this.snap.peer || this.snap.direct) return;
    this.set({ relay: true });
    this.flushAutoOffer();
  }

  private teardownPeer() {
    if (this.relayTimer) clearTimeout(this.relayTimer);
    if (this.iceTimer) clearTimeout(this.iceTimer);
    const dc = this.dc;
    this.dc = null; // so its onclose doesn't count as an unexpected drop
    dc?.close();
    this.pc?.close();
    this.dc = null;
    this.pc = null;
    this.incoming = null;
    this.sending = false;
    this.sendQueue = [];
    // Anything mid-flight is now failed; it can be retried after reconnecting.
    this.set({
      direct: false,
      relay: false,
      transfers: this.snap.transfers.map((t) =>
        t.status === "transferring" || t.status === "queued" ? { ...t, status: "failed" } : t,
      ),
    });
  }

  private signal(data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; restart?: boolean }) {
    if (!this.snap.peer) return;
    this.channel?.send("signal", { from: this.snap.me.peerId, to: this.snap.peer.peerId, ...data });
  }

  private async onSignal(m: SignalMsg) {
    if (m.to !== this.snap.me.peerId) return;
    if (m.from !== this.snap.peer?.peerId || !this.pc) {
      this.early.push(m);
      if (this.early.length > 50) this.early.shift();
      return;
    }
    const pc = this.pc;
    try {
      if (m.restart) {
        if (!this.polite) await this.iceRestart();
      } else if (m.sdp) {
        await pc.setRemoteDescription(m.sdp);
        if (m.sdp.type === "offer") {
          await pc.setLocalDescription(await pc.createAnswer());
          this.signal({ sdp: pc.localDescription?.toJSON() });
        }
        for (const c of this.pendingIce.splice(0)) await pc.addIceCandidate(c);
      } else if (m.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(m.candidate);
        else this.pendingIce.push(m.candidate);
      }
    } catch (e) {
      console.warn("signal error", e);
    }
  }

  private attachChannel(dc: RTCDataChannel) {
    this.dc = dc;
    dc.binaryType = "arraybuffer";
    dc.bufferedAmountLowThreshold = LOW_WATER;
    dc.onopen = () => {
      if (this.relayTimer) clearTimeout(this.relayTimer);
      this.everDirect = true;
      this.set({ direct: true, relay: false, reconnecting: false });
      this.flushAutoOffer();
      this.resumeAccepted();
      void this.checkRoute();
    };
    dc.onclose = () => {
      if (this.dc !== dc) return; // we closed it ourselves
      // The other side's link went away (it closed, reloaded, or the route died).
      this.set({ direct: false });
      if (this.snap.peer && !this.snap.away) this.restartPeer();
      else this.teardownPeer();
    };
    dc.onmessage = (e) => {
      if (typeof e.data === "string") this.onMessage(JSON.parse(e.data) as Msg);
      else this.onChunk(e.data as ArrayBuffer);
    };
  }

  private send(msg: Msg) {
    if (this.dc?.readyState === "open") this.dc.send(JSON.stringify(msg));
    else if (this.snap.relay && this.snap.peer)
      this.channel?.send("relay", { to: this.snap.peer.peerId, msg });
  }

  /**
   * Which way the bytes actually go, from the selected ICE candidate pair:
   * "host" on both ends means phone → router → phone on the same network;
   * a relay candidate means TURN; anything else crosses the internet.
   */
  private async checkRoute() {
    const pc = this.pc;
    if (!pc) return;
    try {
      const stats = await pc.getStats();
      let pair: any = null;
      stats.forEach((r: any) => {
        if (r.type === "transport" && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId);
      });
      if (!pair) stats.forEach((r: any) => {
        if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") pair = r;
      });
      if (!pair || this.pc !== pc) return;
      const local = stats.get(pair.localCandidateId)?.candidateType;
      const remote = stats.get(pair.remoteCandidateId)?.candidateType;
      const route = local === "relay" || remote === "relay" ? "relay" : local === "host" && remote === "host" ? "local" : "internet";
      if (route !== this.snap.route) this.set({ route });
    } catch {
      /* stats unavailable */
    }
  }

  get canSendFiles() {
    return this.dc?.readyState === "open";
  }

  // ---- sending ----
  private autoOffer: ShareItem[] = [];

  /** Queue items to offer as soon as we're connected. */
  offerWhenReady(items: ShareItem[]) {
    this.autoOffer.push(...items);
    this.flushAutoOffer();
  }

  private flushAutoOffer() {
    if (!this.snap.peer || (!this.snap.direct && !this.snap.relay) || !this.autoOffer.length) return;
    const items = this.autoOffer.splice(0);
    this.offer(items);
  }

  offer(items: ShareItem[]) {
    if (!items.length) return;
    const fresh = items.map((i) => ({ ...i, id: this.outgoing.has(i.id) ? `${i.id}-${Date.now()}` : i.id }));
    const sendable = fresh.filter((i) => i.kind !== "file" || this.canSendFiles);
    const blocked = fresh.filter((i) => !sendable.includes(i));
    for (const i of fresh) this.outgoing.set(i.id, i);
    this.set({
      transfers: [
        ...this.snap.transfers,
        ...sendable.map((i) => ({ item: wire(i), direction: "out" as const, status: "awaiting" as const, progress: 0, at: Date.now() })),
        ...blocked.map((i) => ({ item: wire(i), direction: "out" as const, status: "failed" as const, progress: 0, at: Date.now() })),
      ],
    });
    if (sendable.length) this.send({ t: "offer", items: sendable.map(wire) });
    this.touch();
  }

  retry(id: string) {
    const item = this.outgoing.get(id);
    if (!item) return;
    this.set({ transfers: this.snap.transfers.filter((t) => !(t.item.id === id && t.direction === "out")) });
    this.outgoing.delete(id);
    this.offer([item]);
  }

  private async pump() {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.sendQueue.length) {
        const id = this.sendQueue.shift()!;
        const item = this.outgoing.get(id);
        const dc = this.dc;
        if (!item?.file || !dc || dc.readyState !== "open") {
          this.updateTransfer(id, "out", { status: "failed" });
          continue;
        }
        this.updateTransfer(id, "out", { status: "transferring", rate: 0 });
        dc.send(JSON.stringify({ t: "start", id } satisfies Msg));
        const file = item.file;
        const max = (this.pc?.sctp?.maxMessageSize ?? 0) || 64 * 1024;
        const chunk = Math.min(MAX_CHUNK, max);
        let offset = 0;
        let lastUi = 0;
        const t0 = performance.now();
        // Read the next piece from disk while the current one is going out.
        let next = file.slice(0, chunk).arrayBuffer();
        while (offset < file.size) {
          if (dc.readyState !== "open") throw new Error("channel closed");
          if (this.cancelled.has(id)) break;
          if (dc.bufferedAmount > HIGH_WATER) {
            // Wait for the buffer to drain, or for the link to close under us.
            await new Promise<void>((r) => {
              dc.addEventListener("bufferedamountlow", () => r(), { once: true });
              dc.addEventListener("close", () => r(), { once: true });
            });
          }
          const buf = await next;
          if (offset + buf.byteLength < file.size) next = file.slice(offset + buf.byteLength, offset + buf.byteLength + chunk).arrayBuffer();
          dc.send(buf);
          offset += buf.byteLength;
          const now = performance.now();
          if (now - lastUi > 120) {
            lastUi = now;
            this.updateTransfer(id, "out", { progress: offset / file.size, rate: offset / ((now - t0) / 1000) });
            this.touch();
          }
        }
        if (this.cancelled.has(id)) continue;
        dc.send(JSON.stringify({ t: "end", id } satisfies Msg));
        this.updateTransfer(id, "out", { progress: 1 });
      }
    } catch {
      /* teardownPeer marks in-flight items failed */
    } finally {
      this.sending = false;
    }
  }

  /** After a reconnect, resend files the receiver already said yes to. */
  private resumeAccepted() {
    const again = this.snap.transfers.filter((t) => t.direction === "out" && t.status === "failed" && this.accepted.has(t.item.id));
    if (!again.length) return;
    for (const t of again) {
      this.updateTransfer(t.item.id, "out", { status: "queued", progress: 0 });
      this.sendQueue.push(t.item.id);
    }
    void this.pump();
  }

  // ---- receiving ----
  /**
   * Accept/decline incoming items. Files that won't fit on this phone stay
   * pending and come back in `tooBig`, with the reason, so the UI can say so.
   */
  async decideChecked(accept: string[], reject: string[]): Promise<{ name: string; reason: string }[]> {
    const tooBig: { name: string; reason: string }[] = [];
    const ok: string[] = [];
    for (const id of accept) {
      const t = this.snap.transfers.find((x) => x.item.id === id && x.direction === "in");
      if (t?.item.kind === "file" && t.item.size) {
        const r = await canReceive(t.item.size);
        if (!r.ok) {
          tooBig.push({ name: t.item.name, reason: r.reason ?? "Not enough space" });
          continue;
        }
      }
      ok.push(id);
    }
    if (ok.length || reject.length) this.decide(ok, reject);
    return tooBig;
  }

  decide(accept: string[], reject: string[]) {
    const now = this.snap.transfers.map((t) => {
      if (t.direction !== "in") return t;
      if (accept.includes(t.item.id))
        return { ...t, status: t.item.kind === "file" ? ("queued" as const) : ("done" as const), progress: t.item.kind === "file" ? 0 : 1 };
      if (reject.includes(t.item.id)) return { ...t, status: "rejected" as const };
      return t;
    });
    this.set({ transfers: now });
    this.send({ t: "decide", accept, reject });
    this.touch();
  }

  private onMessage(msg: Msg) {
    this.touch();
    switch (msg.t) {
      case "offer":
        this.set({
          transfers: [
            ...this.snap.transfers,
            ...msg.items.map((item) => ({ item, direction: "in" as const, status: "pending" as const, progress: 0, at: Date.now() })),
          ],
        });
        navigator.vibrate?.([30, 40, 30]);
        break;
      case "decide":
        for (const id of msg.reject) this.updateTransfer(id, "out", { status: "rejected" });
        for (const id of msg.accept) {
          const item = this.outgoing.get(id);
          if (item?.kind === "file") {
            this.accepted.add(id);
            this.updateTransfer(id, "out", { status: "queued" });
            this.sendQueue.push(id);
          } else {
            this.updateTransfer(id, "out", { status: "done", progress: 1 });
          }
        }
        void this.pump();
        break;
      case "start": {
        // Also covers a resend after a reconnect: start over from the first byte.
        this.incoming?.sink.abort();
        const id = msg.id;
        const size = this.snap.transfers.find((x) => x.item.id === id && x.direction === "in")?.item.size;
        const sink = openSink(`${this.filePrefix}${id}-${Date.now().toString(36)}`, size ?? Infinity);
        this.incoming = { id, sink, bytes: 0, t0: performance.now() };
        sink.failed.catch((e) => {
          console.warn("receive failed:", (e as Error)?.message ?? e);
          // Disk full or storage lost: stop the sender and say so.
          if (this.incoming?.sink !== sink) return;
          this.incoming = null;
          const full = /space|quota/i.test(String((e as Error)?.message ?? e));
          this.updateTransfer(id, "in", { status: "failed", note: full ? "Not enough space on this phone" : "Couldn't save the file" });
          this.send({ t: "abort", id, reason: full ? "space" : "error" });
        });
        this.updateTransfer(id, "in", { status: "transferring", progress: 0 });
        break;
      }
      case "end": {
        const inc = this.incoming;
        if (!inc || inc.id !== msg.id) break;
        this.incoming = null;
        const t = this.snap.transfers.find((x) => x.item.id === msg.id && x.direction === "in");
        void inc.sink.finish(t?.item.mime || "application/octet-stream").then(
          (blob) => {
            const ok = !t?.item.size || blob.size === t.item.size;
            this.updateTransfer(msg.id, "in", ok ? { status: "done", progress: 1, blobUrl: URL.createObjectURL(blob) } : { status: "failed" });
            if (ok) this.send({ t: "received", id: msg.id });
            navigator.vibrate?.(20);
          },
          () => this.updateTransfer(msg.id, "in", { status: "failed" }),
        );
        break;
      }
      case "received":
        this.updateTransfer(msg.id, "out", { status: "done", progress: 1 });
        break;
      case "abort":
        // Either side can stop a file: the sender (it failed) or the receiver (no room).
        if (this.outgoing.has(msg.id)) {
          this.cancelled.add(msg.id);
          this.accepted.delete(msg.id);
          this.updateTransfer(msg.id, "out", { status: "failed", note: msg.reason === "space" ? "Their phone ran out of space" : undefined });
        } else {
          this.updateTransfer(msg.id, "in", { status: "failed" });
          if (this.incoming?.id === msg.id) {
            this.incoming.sink.abort();
            this.incoming = null;
          }
        }
        break;
    }
  }

  private lastChunkUi = 0;
  private onChunk(buf: ArrayBuffer) {
    const inc = this.incoming;
    if (!inc) return;
    // Count first: handing the buffer to the disk worker empties it.
    inc.bytes += buf.byteLength;
    inc.sink.write(buf);
    const now = performance.now();
    if (now - this.lastChunkUi > 80) {
      this.lastChunkUi = now;
      const t = this.snap.transfers.find((x) => x.item.id === inc.id && x.direction === "in");
      if (t?.item.size) this.updateTransfer(inc.id, "in", { progress: inc.bytes / t.item.size, rate: inc.bytes / ((now - inc.t0) / 1000) });
      this.touch();
    }
  }
}

export function wire(item: ShareItem): WireItem {
  const { file: _file, ...rest } = item;
  void _file;
  return rest;
}
