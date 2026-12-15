"use client";

import Link from "next/link";
import { useRef } from "react";
import { Avatar } from "@/components/Avatar";
import { IconArrowLeft, IconPlus, IconX } from "@/components/Icons";
import { updateProfile, useProfile, type Profile, type ProfileField } from "@/lib/profile";

/** Small square JPEG so it fits comfortably in a contact card and vCard. */
async function avatarFrom(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = c.height = 160;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 160, 160);
  return c.toDataURL("image/jpeg", 0.8);
}

const FIELDS: { key: Exclude<ProfileField, "links">; label: string; placeholder: string; type: string }[] = [
  { key: "phone", label: "Phone", placeholder: "+1 555 0100", type: "tel" },
  { key: "email", label: "Email", placeholder: "you@example.com", type: "email" },
  { key: "instagram", label: "Instagram", placeholder: "@handle", type: "text" },
  { key: "linkedin", label: "LinkedIn", placeholder: "handle or profile URL", type: "text" },
  { key: "website", label: "Website", placeholder: "https://…", type: "url" },
];

export default function ProfilePage() {
  const p = useProfile();
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Profile>) => updateProfile(patch);
  const toggle = (k: ProfileField) => set({ include: { ...p.include, [k]: !p.include[k] } });

  return (
    <>
      <header className="flex items-center gap-3 py-2">
        <Link href="/" className="btn btn-ghost h-10 w-10" aria-label="Back">
          <IconArrowLeft />
        </Link>
        <span className="label">Profile</span>
      </header>

      <h1 className="mt-6 text-[40px] font-medium leading-[0.95] tracking-[-0.055em]">
        Your <em className="font-serif font-normal">card</em>.
      </h1>
      <p className="mt-2 text-[14px] text-mute">What people get when you share it. Stored only on this phone.</p>

      <div className="mt-7 flex items-center gap-4">
        <button onClick={() => fileRef.current?.click()} className="relative" aria-label="Change photo">
          <Avatar name={p.name || "?"} src={p.avatar} size={72} />
          <span className="absolute -bottom-0.5 -right-0.5 grid h-7 w-7 place-items-center rounded-full border-2 border-ink bg-paper text-ink">
            <IconPlus width={16} height={16} />
          </span>
        </button>
        {p.avatar && (
          <button onClick={() => set({ avatar: undefined })} className="label underline-offset-4 active:underline">
            Remove photo
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) set({ avatar: await avatarFrom(f) });
            e.target.value = "";
          }}
        />
      </div>

      <div className="mt-6 space-y-5">
        <label className="block">
          <span className="label mb-2 block">Display name · shown when you connect</span>
          <input
            value={p.name}
            onChange={(e) => set({ name: e.target.value })}
            maxLength={40}
            className="w-full rounded-2xl bg-surface px-4 py-3.5 text-[15px] outline-none ring-1 ring-line focus:ring-paper/40"
          />
        </label>

        <div>
          <div className="mb-2 flex items-baseline justify-between">
            <span className="label">On your card</span>
            <span className="label">Include</span>
          </div>
          <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
            {FIELDS.map((f) => (
              <div key={f.key} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-mute">{f.label}</div>
                  <input
                    type={f.type}
                    value={p[f.key]}
                    placeholder={f.placeholder}
                    onChange={(e) => set({ [f.key]: e.target.value } as Partial<Profile>)}
                    className="w-full bg-transparent py-0.5 text-[15px] outline-none placeholder:text-faint"
                  />
                </div>
                <Switch on={p.include[f.key]} onClick={() => toggle(f.key)} label={`Include ${f.label}`} />
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="label">Custom links</span>
            <Switch on={p.include.links} onClick={() => toggle("links")} label="Include custom links" />
          </div>
          <div className="space-y-2">
            {p.links.map((l, i) => (
              <div key={i} className="flex gap-2">
                <input
                  value={l.label}
                  placeholder="Label"
                  onChange={(e) => set({ links: p.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
                  className="w-28 rounded-xl bg-surface px-3 py-2.5 text-[14px] outline-none ring-1 ring-line focus:ring-paper/40"
                />
                <input
                  value={l.url}
                  placeholder="https://…"
                  type="url"
                  onChange={(e) => set({ links: p.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })}
                  className="min-w-0 flex-1 rounded-xl bg-surface px-3 py-2.5 text-[14px] outline-none ring-1 ring-line focus:ring-paper/40"
                />
                <button onClick={() => set({ links: p.links.filter((_, j) => j !== i) })} className="grid w-10 place-items-center text-mute" aria-label="Remove link">
                  <IconX width={18} height={18} />
                </button>
              </div>
            ))}
            <button onClick={() => set({ links: [...p.links, { label: "", url: "" }] })} className="btn btn-ghost px-3.5 py-2 text-[13px]">
              <IconPlus width={16} height={16} /> Add link
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-2xl bg-surface px-4 py-3.5 ring-1 ring-line">
          <div className="pr-4">
            <div className="text-[15px]">Send tray as soon as we connect</div>
            <div className="text-[12.5px] text-mute">They still accept each item</div>
          </div>
          <Switch on={p.autoSend} onClick={() => set({ autoSend: !p.autoSend })} label="Send tray automatically" />
        </div>

        <p className="pb-6 text-[12.5px] leading-relaxed text-mute">
          Sent only when you add “My card” to a share, with only the fields switched on above.
        </p>
      </div>
    </>
  );
}

function Switch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? "bg-signal" : "bg-raised ring-1 ring-line"}`}
    >
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-paper transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${on ? "left-6" : "left-1"}`} />
    </button>
  );
}
