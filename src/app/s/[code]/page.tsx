"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AddBar } from "@/components/AddBar";
import { Avatar } from "@/components/Avatar";
import { IconArrowLeft, IconCheck, IconCopy, IconDownload, IconExternal, IconLock, IconRetry, IconX } from "@/components/Icons";
import { ItemCard } from "@/components/ItemCard";
import { Problem } from "@/components/Problem";
import { QrCode } from "@/components/QrCode";
import { Toaster, toast } from "@/components/Toast";
import { tabPeerId, isValidCode } from "@/lib/id";
import { markShared } from "@/lib/install";
import { handleUrl, mapsUrl, safeHref, toVCard } from "@/lib/items";
import { haptic } from "@/lib/motion";
import { getProfile } from "@/lib/profile";
import { Room, type RoomSnapshot } from "@/lib/room";
import { endSession } from "@/lib/sessions";
import { tray, useTray } from "@/lib/tray";
import type { SessionStatus, Transfer } from "@/lib/types";

export default function SessionPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [room, setRoom] = useState<Room | null>(null);

  useEffect(() => {
    if (!isValidCode(code)) return;
    const p = getProfile();
    const r = new Room(code, { peerId: tabPeerId(), name: p.name || "Someone", avatar: p.avatar });
    setRoom(r);
    void r.join();
    if (p.autoSend) r.offerWhenReady(tray.take());
    return () => r.leave();
  }, [code]);

  if (!isValidCode(code)) return <Problem title="That link isn't valid" body="Ask for a fresh QR code, or tap phones again." />;
  if (!room) return null;
  return <Space room={room} code={code} onLeave={() => { void endSession(code); router.push("/"); }} />;
}

function Space({ room, code, onLeave }: { room: Room; code: string; onLeave: () => void }) {
  const s = useSyncExternalStore(room.subscribe, room.getSnapshot, room.getSnapshot);
  const trayItems = useTray();
  const [prev, setPrev] = useState<SessionStatus>(s.status);

  // Haptic + feedback on the moment of connection.
  if (prev !== s.status) {
    setPrev(s.status);
    if ((s.status === "connected" || s.status === "transferring") && (prev === "connecting" || prev === "waiting")) haptic([30, 50, 60]);
  }

  const incoming = s.transfers.filter((t) => t.direction === "in").sort((a, b) => b.at - a.at);
  const outgoing = s.transfers.filter((t) => t.direction === "out").sort((a, b) => b.at - a.at);
  const pending = incoming.filter((t) => t.status === "pending");
  const live = !!s.peer && (s.direct || s.relay);
  const anyDone = s.transfers.some((t) => t.status === "done");
  // Arrived by bumping: the other phone is on its way, so no QR code. If it
  // hasn't shown up after 12 s, fall back to the QR code so they can still join.
  const [viaBump, setViaBump] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("via") !== "bump") return;
    setViaBump(true);
    const t = setTimeout(() => setViaBump(false), 12000);
    return () => clearTimeout(t);
  }, []);
  const joining = viaBump && !s.peer && !s.transfers.length;
  useWakeLock();
  useEffect(() => {
    if (anyDone) markShared();
  }, [anyDone]);

  if (s.status === "expired") return <Problem title="Session expired" body="It was idle for 5 minutes, so it was closed and cleaned up." />;
  if (s.status === "full") return <Problem title="This session is full" body="Sessions are just between two people. Ask them to tap phones with you instead." />;
  if (s.status === "error") return <Problem title="Couldn't connect" body={s.error ?? "Check your internet connection and try again."} />;

  const statusLabel = statusText(s);
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center gap-3 py-2">
        <button onClick={onLeave} className="btn btn-ghost h-10 w-10 shrink-0" aria-label="Leave session">
          <IconArrowLeft width={19} height={19} />
        </button>
        <div className="label flex min-w-0 items-center gap-2">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot(s)}`} />
          <span className="truncate">{statusLabel}</span>
          {s.direct && <IconLock width={11} height={11} className="shrink-0" />}
        </div>
      </header>

      {/* Who you're with */}
      <section className="pt-6">
        {s.peer ? (
          <div className="flex items-end justify-between gap-3">
            <h1 className="min-w-0 text-[40px] font-medium leading-[0.95] tracking-[-0.055em]">
              <span className="block text-faint">With</span>
              <span className="block truncate">{s.peer.name}</span>
            </h1>
            <Avatar name={s.peer.name} src={s.peer.avatar} size={52} />
          </div>
        ) : (
          <h1 className="text-[40px] font-medium leading-[0.95] tracking-[-0.055em]">
            {s.transfers.length ? (
              <>
                They left.
              </>
            ) : (
              <>
                {joining ? (
                  <>
                    Connecting<span className="text-faint">…</span>
                  </>
                ) : (
                  <>
                    Waiting for <span className="text-faint">someone.</span>
                  </>
                )}
              </>
            )}
          </h1>
        )}
      </section>

      {!s.peer && !s.transfers.length && (joining ? <Joining /> : <Waiting code={code} />)}

      {s.peer && !live && !s.transfers.length && (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
          <div className="relative h-24 w-24">
            <span className="ring ring-fast absolute inset-0 rounded-full border border-paper/40" />
            <Avatar name={s.peer.name} src={s.peer.avatar} size={96} />
          </div>
          <p className="label">Linking directly…</p>
        </div>
      )}

      {(live || s.transfers.length > 0) && (
        <div className="flex-1 space-y-7 pt-7">
          {pending.length > 0 && (
            <section className="pop space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="label flex items-center gap-2 !text-paper">
                  <span className="live-dot h-1.5 w-1.5 rounded-full bg-signal" />
                  Incoming · {String(pending.length).padStart(2, "0")}
                </span>
                {pending.length > 1 && (
                  <div className="flex gap-4">
                    <button onClick={() => void accept(room, [], pending.map((t) => t.item.id))} className="label underline-offset-4 active:underline">
                      Decline all
                    </button>
                    <button onClick={() => void accept(room, pending.map((t) => t.item.id), [])} className="label !text-paper underline-offset-4 active:underline">
                      Accept all
                    </button>
                  </div>
                )}
              </div>
              <div className="space-y-2 rounded-[20px] p-1 ring-1 ring-line-strong">
                {pending.map((t) => (
                  <ItemCard
                    key={t.item.id}
                    item={t.item}
                    right={
                      <div className="flex gap-1.5">
                        <button onClick={() => void accept(room, [], [t.item.id])} className="btn btn-ghost h-9 w-9" aria-label={`Decline ${t.item.name}`}>
                          <IconX width={16} height={16} />
                        </button>
                        <button onClick={() => void accept(room, [t.item.id], [])} className="btn btn-primary h-9 w-9" aria-label={`Accept ${t.item.name}`}>
                          <IconCheck width={16} height={16} />
                        </button>
                      </div>
                    }
                  />
                ))}
              </div>
            </section>
          )}

          <TransferList title="Received" list={incoming.filter((t) => t.status !== "pending")} empty={live ? "Nothing yet. What they send lands here for you to accept." : undefined} />
          <TransferList title="Sent" list={outgoing} onRetry={(id) => room.retry(id)} />

          {s.direct && s.route === "internet" && (
            <p className="text-[12.5px] leading-relaxed text-mute">
              Going over the internet. On the same Wi‑Fi, files go phone to phone through the router: faster, and no mobile data.
            </p>
          )}

          {!s.direct && s.relay && (
            <p className="rounded-2xl p-3.5 text-[13px] leading-relaxed text-mute ring-1 ring-line">
              <span className="label mb-1 block !text-paper">Relayed connection</span>
              A direct link couldn&apos;t be made on this network, so links, text and cards are relayed. Files need a direct link: try the same Wi‑Fi.
            </p>
          )}
        </div>
      )}

      {(live || (!s.peer && !s.transfers.length)) && (
        <section className="sticky bottom-0 -mx-5 mt-6 space-y-3 border-t border-line bg-ink/85 px-5 pb-1 pt-4 backdrop-blur-xl">
          {live && trayItems.length > 0 && (
            <button onClick={() => room.offer(tray.take())} className="btn btn-primary w-full py-3.5">
              Send {trayItems.length} from your tray
            </button>
          )}
          <div className="label">{live ? "Send more" : "Queue something to send"}</div>
          <AddBar
            compact
            onAdd={(items) => {
              if (live) room.offer(items);
              else room.offerWhenReady(items);
              if (!live) toast(`Queued ${items.length}`);
            }}
          />
        </section>
      )}
      <Toaster />
    </div>
  );
}

function statusText(s: RoomSnapshot): string {
  const label: Record<SessionStatus, string> = {
    creating: "Starting",
    waiting: "Session open",
    connecting: "Connecting",
    connected: !s.direct ? "Connected · relay" : s.route === "local" ? "Connected · Wi‑Fi direct" : s.route === "internet" ? "Connected · over internet" : s.route === "relay" ? "Connected · relayed" : "Connected · direct",
    reconnecting: "Reconnecting…",
    transferring: "Transferring",
    completed: "All done",
    expired: "Expired",
    disconnected: "Disconnected · they can rejoin",
    full: "Full",
    error: "Error",
  };
  return label[s.status];
}

function statusDot(s: RoomSnapshot): string {
  if (s.status === "connected" || s.status === "completed") return "bg-ok";
  if (s.status === "transferring") return "live-dot bg-signal";
  if (s.status === "reconnecting") return "live-dot bg-mute";
  if (s.status === "disconnected") return "bg-bad";
  return "live-dot bg-mute";
}

function Joining() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 py-8">
      <div className="relative h-24 w-24">
        <span className="ring ring-fast absolute inset-0 rounded-full border border-paper/40" />
        <span className="ring ring-fast ring-2 absolute inset-0 rounded-full border border-paper/25" />
        <span className="absolute inset-6 rounded-full bg-signal" />
      </div>
      <p className="label">Linking the two phones</p>
    </div>
  );
}

function Waiting({ code }: { code: string }) {
  const [origin, setOrigin] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    setOrigin(location.origin);
    const exp = Number(new URLSearchParams(location.search).get("exp"));
    if (!exp) return;
    const tick = () => setLeft(Math.max(0, exp - Date.now()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  const url = useMemo(() => (origin ? `${origin}/j/${code}` : ""), [origin, code]);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-8 text-center">
      <div className="pop rounded-[28px] bg-paper p-3.5">{url && <QrCode value={url} size={224} />}</div>
      <div className="space-y-1.5">
        <p className="text-[15px]">Scan with their camera</p>
        <p className="label">
          {left == null ? "Single use" : left > 0 ? `Single use · ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}` : "Expired · go back for a new code"}
        </p>
      </div>
      <button
        onClick={async () => {
          try {
            if (navigator.share) await navigator.share({ title: "Join my Tap session", url });
            else {
              await navigator.clipboard.writeText(url);
              toast("Link copied");
            }
          } catch {
            /* dismissed */
          }
        }}
        className="btn btn-ghost px-5 py-2.5 text-[14px]"
      >
        Send the link instead
      </button>
    </div>
  );
}

function TransferList({ title, list, empty, onRetry }: { title: string; list: Transfer[]; empty?: string; onRetry?: (id: string) => void }) {
  if (!list.length && !empty) return null;
  return (
    <section>
      <div className="label mb-2">{title}{list.length ? ` · ${String(list.length).padStart(2, "0")}` : ""}</div>
      {!list.length ? (
        <p className="rounded-2xl p-4 text-[13px] leading-relaxed text-mute ring-1 ring-line ring-inset">{empty}</p>
      ) : (
        <div className="space-y-2">
          {list.map((t) => (
            <ItemCard
              key={t.item.id + t.direction}
              item={t.item}
              dim={t.status === "rejected"}
              progress={t.status === "transferring" || t.status === "queued" ? t.progress : undefined}
              right={<TransferBadge t={t} onRetry={onRetry} />}
              footer={
                t.direction === "in" && t.status === "done" ? (
                  <ReceivedActions t={t} />
                ) : t.status === "failed" && t.note ? (
                  <p className="text-[12.5px] text-mute">{t.note}</p>
                ) : undefined
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}

function TransferBadge({ t, onRetry }: { t: Transfer; onRetry?: (id: string) => void }) {
  const pill = "rounded-full px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em]";
  switch (t.status) {
    case "awaiting":
      return <span className={`${pill} text-mute ring-1 ring-line`}>Waiting</span>;
    case "queued":
      return <span className={`${pill} text-mute ring-1 ring-line`}>Queued</span>;
    case "transferring":
      return (
        <span className={`${pill} tabular-nums text-paper ring-1 ring-line-strong`}>
          {Math.round(t.progress * 100)}%{t.rate ? ` · ${formatRate(t.rate)}` : ""}
        </span>
      );
    case "done":
      return (
        <span className={`${pill} flex items-center gap-1 text-ok ring-1 ring-ok/30`}>
          <IconCheck width={12} height={12} /> {t.direction === "out" ? "Delivered" : "Received"}
        </span>
      );
    case "rejected":
      return <span className={`${pill} text-faint ring-1 ring-line`}>Declined</span>;
    case "failed":
      return onRetry ? (
        <button onClick={() => onRetry(t.item.id)} className={`${pill} flex items-center gap-1 text-bad ring-1 ring-bad/40`}>
          <IconRetry width={12} height={12} /> Retry
        </button>
      ) : (
        <span className={`${pill} text-bad ring-1 ring-bad/40`}>Failed</span>
      );
    default:
      return null;
  }
}

function ReceivedActions({ t }: { t: Transfer }) {
  const btn = "btn btn-ghost px-3 py-1.5 text-[13px]";
  const { item } = t;
  const vcfUrl = useMemo(() => {
    if (item.kind !== "contact" || !item.contact) return null;
    return URL.createObjectURL(new Blob([toVCard(item.contact)], { type: "text/vcard" }));
  }, [item]);
  useEffect(() => () => { if (vcfUrl) URL.revokeObjectURL(vcfUrl); }, [vcfUrl]);

  switch (item.kind) {
    case "file":
      return (
        <div className="flex flex-wrap gap-2">
          {t.blobUrl && (
            <>
              <a href={t.blobUrl} download={item.name} className={btn}>
                <IconDownload width={15} height={15} /> Save
              </a>
              {item.mime && /^(image|video|audio)\/|^application\/pdf$|^text\//.test(item.mime) && (
                <a href={t.blobUrl} target="_blank" rel="noopener" className={btn}>
                  <IconExternal width={15} height={15} /> Open
                </a>
              )}
            </>
          )}
        </div>
      );
    case "url": {
      const href = safeHref(item.url);
      return (
        <div className="flex flex-wrap gap-2">
          {href && (
            <a href={href} target="_blank" rel="noopener noreferrer" className={btn}>
              <IconExternal width={15} height={15} /> Open
            </a>
          )}
          <CopyButton text={item.url!} className={btn} />
        </div>
      );
    }
    case "text":
      return (
        <div>
          <p className="mb-2 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-paper">{item.text}</p>
          <CopyButton text={item.text!} className={btn} />
        </div>
      );
    case "location":
      return (
        <a href={mapsUrl(item.location!)} target="_blank" rel="noopener noreferrer" className={btn}>
          <IconExternal width={15} height={15} /> Open in Maps
        </a>
      );
    case "contact": {
      const c = item.contact!;
      const links = [
        c.phone && { label: c.phone, href: `tel:${c.phone.replace(/[^\d+]/g, "")}` },
        c.email && { label: c.email, href: `mailto:${c.email}` },
        c.instagram && { label: "Instagram", href: safeHref(handleUrl("instagram", c.instagram)) },
        c.linkedin && { label: "LinkedIn", href: safeHref(handleUrl("linkedin", c.linkedin)) },
        c.website && { label: "Website", href: safeHref(c.website) },
        ...(c.links ?? []).map((l) => ({ label: l.label || "Link", href: safeHref(l.url) })),
      ].filter((x): x is { label: string; href: string } => !!x && !!x.href);
      return (
        <div className="flex flex-wrap gap-2">
          {vcfUrl && (
            <a href={vcfUrl} download={`${c.name || "contact"}.vcf`} className="btn btn-primary px-3 py-1.5 text-[13px]">
              <IconDownload width={15} height={15} /> Save contact
            </a>
          )}
          {links.map((l) => (
            <a key={l.label + l.href} href={l.href} target="_blank" rel="noopener noreferrer" className={btn}>
              {l.label}
            </a>
          ))}
        </div>
      );
    }
  }
}

function CopyButton({ text, className }: { text: string; className: string }) {
  return (
    <button
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast("Copied");
        } catch {
          toast("Couldn't copy");
        }
      }}
    >
      <IconCopy width={15} height={15} /> Copy
    </button>
  );
}

/**
 * Keep the screen on while a session is open: a phone that sleeps mid-transfer
 * suspends the page and drops the link. Re-acquired when the page comes back.
 */
function useWakeLock() {
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    let alive = true;
    const acquire = async () => {
      try {
        const wl = (navigator as any).wakeLock;
        if (wl && document.visibilityState === "visible") lock = await wl.request("screen");
        if (!alive) void lock?.release();
      } catch {
        /* not supported, or battery saver said no */
      }
    };
    const onVis = () => document.visibilityState === "visible" && void acquire();
    void acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release();
    };
  }, []);
}

function formatRate(bps: number): string {
  const mb = bps / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(mb >= 10 ? 0 : 1)} MB/s` : `${Math.round(bps / 1024)} KB/s`;
}

/** Accept/decline, checking that accepted files fit on this phone first. */
async function accept(room: Room, yes: string[], no: string[]) {
  const tooBig = await room.decideChecked(yes, no);
  if (tooBig.length) toast(`${tooBig[0].name}: ${tooBig[0].reason}`);
}
