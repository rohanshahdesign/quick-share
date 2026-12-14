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
  useEffect(() => {
    if (anyDone) markShared();
  }, [anyDone]);

  if (s.status === "expired") return <Problem title="Session expired" body="It was idle for 5 minutes, so it was closed and cleaned up." />;
  if (s.status === "full") return <Problem title="This session is full" body="Sessions are just between two people. Ask them to tap phones with you instead." />;
  if (s.status === "error") return <Problem title="Couldn't connect" body={s.error ?? "Check your internet connection and try again."} />;

  return (
    <>
      <header className="flex items-center gap-3 py-2">
        <button onClick={onLeave} className="grid h-10 w-10 place-items-center rounded-full border border-line bg-panel" aria-label="Leave session">
          <IconArrowLeft />
        </button>
        <div className="min-w-0 flex-1">
          {s.peer ? (
            <div className="flex items-center gap-2.5">
              <Avatar name={s.peer.name} src={s.peer.avatar} size={36} />
              <div className="min-w-0">
                <div className="truncate font-semibold">{s.peer.name}</div>
                <StatusLine s={s} />
              </div>
            </div>
          ) : (
            <div>
              <div className="font-semibold">{s.transfers.length ? "Disconnected" : "Waiting for someone"}</div>
              <StatusLine s={s} />
            </div>
          )}
        </div>
      </header>

      {!s.peer && !s.transfers.length && <Waiting code={code} />}

      {s.peer && !live && (
        <div className="mt-16 flex flex-col items-center gap-4 text-center">
          <div className="relative h-20 w-20">
            <span className="ring ring-fast absolute inset-0 rounded-full border border-accent" />
            <Avatar name={s.peer.name} src={s.peer.avatar} size={80} />
          </div>
          <p className="text-white/80">Linking directly with {s.peer.name}…</p>
        </div>
      )}

      {(live || s.transfers.length > 0) && (
        <div className="flex-1 space-y-6 pt-3">
          {pending.length > 0 && (
            <section className="pop rounded-3xl border border-accent/40 bg-accent/10 p-3">
              <div className="mb-2 flex items-center justify-between px-1">
                <h2 className="text-[15px] font-semibold">
                  {s.peer?.name ?? "They"} wants to share {pending.length} {pending.length === 1 ? "item" : "items"}
                </h2>
              </div>
              <div className="space-y-2">
                {pending.map((t) => (
                  <ItemCard
                    key={t.item.id}
                    item={t.item}
                    right={
                      <div className="flex gap-1.5">
                        <button onClick={() => room.decide([], [t.item.id])} className="grid h-9 w-9 place-items-center rounded-full bg-white/10" aria-label={`Decline ${t.item.name}`}>
                          <IconX width={18} height={18} />
                        </button>
                        <button onClick={() => room.decide([t.item.id], [])} className="grid h-9 w-9 place-items-center rounded-full bg-white text-black" aria-label={`Accept ${t.item.name}`}>
                          <IconCheck width={18} height={18} />
                        </button>
                      </div>
                    }
                  />
                ))}
              </div>
              {pending.length > 1 && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button onClick={() => room.decide([], pending.map((t) => t.item.id))} className="rounded-2xl bg-white/10 py-3 text-sm font-medium">
                    Decline all
                  </button>
                  <button onClick={() => room.decide(pending.map((t) => t.item.id), [])} className="rounded-2xl bg-white py-3 text-sm font-semibold text-black">
                    Accept all
                  </button>
                </div>
              )}
            </section>
          )}

          <TransferList title="Received" list={incoming.filter((t) => t.status !== "pending")} empty={live ? "Nothing yet. Anything they send shows up here for you to accept." : undefined} />
          <TransferList title="Sent" list={outgoing} onRetry={(id) => room.retry(id)} />

          {!s.direct && s.relay && (
            <p className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-[13px] text-amber-100">
              A direct link couldn&apos;t be made on this network, so links, text and cards are relayed. Files need a direct link: try the same Wi‑Fi, or set up a TURN server.
            </p>
          )}
        </div>
      )}

      {(live || (!s.peer && !s.transfers.length)) && (
        <section className="sticky bottom-0 -mx-5 mt-6 space-y-3 border-t border-line bg-ink/90 px-5 pb-1 pt-4 backdrop-blur">
          {live && trayItems.length > 0 && (
            <button onClick={() => room.offer(tray.take())} className="w-full rounded-2xl bg-white py-3.5 font-semibold text-black active:scale-[0.98]">
              Send {trayItems.length} from your tray
            </button>
          )}
          <div className="text-[13px] font-medium text-mute">{live ? "Add more" : "Queue something to send"}</div>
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
    </>
  );
}

function StatusLine({ s }: { s: RoomSnapshot }) {
  const label: Record<SessionStatus, string> = {
    creating: "Starting…",
    waiting: "Session open",
    connecting: "Connecting…",
    connected: s.direct ? "Connected directly" : "Connected via relay",
    transferring: "Transferring…",
    completed: "All done",
    expired: "Expired",
    disconnected: "They left. They can rejoin with the same link.",
    full: "Full",
    error: "Error",
  };
  const dot = s.status === "connected" || s.status === "transferring" || s.status === "completed" ? "bg-emerald-400" : s.status === "disconnected" ? "bg-red-400" : "bg-amber-400";
  return (
    <div className="flex items-center gap-1.5 text-[12px] text-mute">
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label[s.status]}
      {s.direct && <IconLock width={12} height={12} className="ml-0.5" />}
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
    <div className="flex flex-1 flex-col items-center justify-center gap-5 py-8 text-center">
      <div className="pop rounded-3xl bg-white p-3 shadow-[0_0_60px_-10px] shadow-accent/50">{url && <QrCode value={url} size={232} />}</div>
      <div>
        <p className="text-[15px] text-white/85">Ask them to scan this with their camera</p>
        <p className="mt-1 text-[13px] text-mute">
          {left == null ? "Single use, expires soon" : left > 0 ? `Single use · expires in ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}` : "This code has expired; go back and make a new one"}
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
        className="text-sm text-accent2 underline-offset-4 active:underline"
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
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-mute">{title}</h2>
      {!list.length ? (
        <p className="rounded-2xl border border-dashed border-line p-4 text-center text-[13px] text-mute">{empty}</p>
      ) : (
        <div className="space-y-2">
          {list.map((t) => (
            <ItemCard
              key={t.item.id + t.direction}
              item={t.item}
              dim={t.status === "rejected"}
              progress={t.status === "transferring" || t.status === "queued" ? t.progress : undefined}
              right={<TransferBadge t={t} onRetry={onRetry} />}
              footer={t.direction === "in" && t.status === "done" ? <ReceivedActions t={t} /> : undefined}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function TransferBadge({ t, onRetry }: { t: Transfer; onRetry?: (id: string) => void }) {
  const pill = "rounded-full px-2.5 py-1 text-[12px] font-medium";
  switch (t.status) {
    case "awaiting":
      return <span className={`${pill} bg-white/10 text-white/70`}>Waiting…</span>;
    case "queued":
      return <span className={`${pill} bg-white/10 text-white/70`}>Queued</span>;
    case "transferring":
      return <span className={`${pill} bg-accent/20 text-violet-200`}>{Math.round(t.progress * 100)}%</span>;
    case "done":
      return (
        <span className={`${pill} flex items-center gap-1 bg-emerald-500/15 text-emerald-300`}>
          <IconCheck width={14} height={14} /> {t.direction === "out" ? "Delivered" : "Received"}
        </span>
      );
    case "rejected":
      return <span className={`${pill} bg-white/5 text-mute`}>Declined</span>;
    case "failed":
      return onRetry ? (
        <button onClick={() => onRetry(t.item.id)} className={`${pill} flex items-center gap-1 bg-red-500/15 text-red-300`}>
          <IconRetry width={14} height={14} /> Retry
        </button>
      ) : (
        <span className={`${pill} bg-red-500/15 text-red-300`}>Failed</span>
      );
    default:
      return null;
  }
}

function ReceivedActions({ t }: { t: Transfer }) {
  const btn = "flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[13px] font-medium active:bg-white/20";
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
          <p className="mb-2 whitespace-pre-wrap break-words text-[14px] text-white/85">{item.text}</p>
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
            <a href={vcfUrl} download={`${c.name || "contact"}.vcf`} className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-black active:bg-white/80">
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
