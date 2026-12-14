"use client";

import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { DEMO_MODE, SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";
import type { PeerMeta } from "./types";

type Handler = (payload: any) => void;

/**
 * Minimal signalling channel: broadcast events plus presence. Backed by
 * Supabase Realtime in production, or BroadcastChannel in demo mode.
 * File contents never pass through here; only small JSON messages.
 */
export interface SignalChannel {
  send(event: string, payload: unknown): void;
  on(event: string, handler: Handler): () => void;
  track(meta: PeerMeta): void;
  onPresence(handler: (peers: PeerMeta[]) => void): () => void;
  close(): void;
}

interface OpenOptions {
  /** Deliver our own broadcasts back to us (used for bump timing). */
  self?: boolean;
  presenceKey?: string;
}

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 40 } },
    });
  }
  return client;
}

export function openChannel(name: string, opts: OpenOptions = {}): Promise<SignalChannel> {
  return DEMO_MODE ? openLocal(name, opts) : openSupabase(name, opts);
}

class Emitter {
  private handlers = new Map<string, Set<Handler>>();
  on(event: string, h: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(h);
    return () => this.handlers.get(event)?.delete(h);
  }
  emit(event: string, payload: unknown) {
    this.handlers.get(event)?.forEach((h) => h(payload));
  }
}

async function openSupabase(name: string, opts: OpenOptions): Promise<SignalChannel> {
  const sb = supabase();
  const events = new Emitter();
  const presence = new Emitter();
  const channel: RealtimeChannel = sb.channel(name, {
    config: {
      broadcast: { self: !!opts.self, ack: false },
      presence: { key: opts.presenceKey ?? "" },
    },
  });

  channel.on("broadcast", { event: "*" }, (msg) => events.emit(msg.event, msg.payload));
  channel.on("presence", { event: "sync" }, () => {
    const state = channel.presenceState<PeerMeta>();
    const peers: PeerMeta[] = [];
    for (const list of Object.values(state)) {
      const m = list[0];
      if (m) peers.push({ peerId: m.peerId, name: m.name, avatar: m.avatar, joinedAt: m.joinedAt });
    }
    presence.emit("sync", peers);
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out connecting to signalling server")), 10000);
    channel.subscribe((status, err) => {
      if (status === "SUBSCRIBED") {
        clearTimeout(timer);
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        clearTimeout(timer);
        reject(err ?? new Error(`Realtime ${status}`));
      }
    });
  });

  return {
    send: (event, payload) => {
      void channel.send({ type: "broadcast", event, payload });
    },
    on: (event, h) => events.on(event, h),
    track: (meta) => {
      void channel.track(meta);
    },
    onPresence: (h) => presence.on("sync", h),
    close: () => {
      void channel.untrack();
      void sb.removeChannel(channel);
    },
  };
}

/**
 * Demo transport: BroadcastChannel between tabs of the same browser, with a
 * small presence emulation (join / here / leave + heartbeat).
 */
async function openLocal(name: string, opts: OpenOptions): Promise<SignalChannel> {
  const bc = new BroadcastChannel(`tap:${name}`);
  const events = new Emitter();
  const presence = new Emitter();
  const peers = new Map<string, { meta: PeerMeta; seen: number }>();
  let mine: PeerMeta | null = null;

  const emitPresence = () => {
    const list = [...peers.values()].map((p) => p.meta);
    if (mine) list.push(mine);
    presence.emit("sync", list);
  };

  bc.onmessage = (e) => {
    const msg = e.data as { t: string; event?: string; payload?: any; meta?: PeerMeta; id?: string };
    if (msg.t === "b" && msg.event) events.emit(msg.event, msg.payload);
    else if (msg.t === "join" || msg.t === "here" || msg.t === "beat") {
      const isNew = !peers.has(msg.meta!.peerId);
      peers.set(msg.meta!.peerId, { meta: msg.meta!, seen: Date.now() });
      if (msg.t === "join" && mine) bc.postMessage({ t: "here", meta: mine });
      if (isNew) emitPresence();
    } else if (msg.t === "leave" && msg.id) {
      if (peers.delete(msg.id)) emitPresence();
    }
  };

  const beat = setInterval(() => {
    if (mine) bc.postMessage({ t: "beat", meta: mine });
    let changed = false;
    for (const [id, p] of peers) {
      if (Date.now() - p.seen > 5000) {
        peers.delete(id);
        changed = true;
      }
    }
    if (changed) emitPresence();
  }, 1500);

  const onUnload = () => mine && bc.postMessage({ t: "leave", id: mine.peerId });
  window.addEventListener("pagehide", onUnload);

  return {
    send: (event, payload) => {
      bc.postMessage({ t: "b", event, payload });
      // Simulate a small network hop so self-echo timing resembles the real thing.
      if (opts.self) setTimeout(() => events.emit(event, payload), 30);
    },
    on: (event, h) => events.on(event, h),
    track: (meta) => {
      mine = meta;
      bc.postMessage({ t: "join", meta });
      emitPresence();
    },
    onPresence: (h) => presence.on("sync", h),
    close: () => {
      onUnload();
      clearInterval(beat);
      window.removeEventListener("pagehide", onUnload);
      bc.close();
    },
  };
}
