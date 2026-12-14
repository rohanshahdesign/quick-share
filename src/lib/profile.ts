"use client";

import { useEffect, useState } from "react";
import { createStore, useStore } from "./store";
import type { ContactCard } from "./types";

export type ProfileField = "phone" | "email" | "instagram" | "linkedin" | "website" | "links";

export interface Profile {
  name: string;
  avatar?: string;
  phone: string;
  email: string;
  instagram: string;
  linkedin: string;
  website: string;
  links: { label: string; url: string }[];
  /** Which fields go into the card you share. Name is always included. */
  include: Record<ProfileField, boolean>;
  /** Offer the tray automatically the moment you connect. */
  autoSend: boolean;
}

const ADJ = ["Swift", "Bright", "Quiet", "Lucky", "Sunny", "Bold", "Calm", "Wild", "Cosmic", "Neon"];
const NOUN = ["Otter", "Falcon", "Fox", "Comet", "Panda", "Koi", "Lynx", "Robin", "Orca", "Maple"];

function defaultProfile(): Profile {
  const r = crypto.getRandomValues(new Uint8Array(2));
  return {
    name: `${ADJ[r[0] % ADJ.length]} ${NOUN[r[1] % NOUN.length]}`,
    phone: "",
    email: "",
    instagram: "",
    linkedin: "",
    website: "",
    links: [],
    include: { phone: true, email: true, instagram: true, linkedin: true, website: true, links: true },
    autoSend: true,
  };
}

const KEY = "tap.profile.v1";
const blank: Profile = { ...{ name: "", phone: "", email: "", instagram: "", linkedin: "", website: "", links: [], autoSend: true }, include: { phone: true, email: true, instagram: true, linkedin: true, website: true, links: true } };
export const profileStore = createStore<Profile>(blank);
let loaded = false;

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    profileStore.set(raw ? { ...defaultProfile(), ...JSON.parse(raw) } : defaultProfile());
    if (!raw) save(profileStore.get());
  } catch {
    profileStore.set(defaultProfile());
  }
}

function save(p: Profile) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

export function updateProfile(patch: Partial<Profile>) {
  load();
  profileStore.set((p) => {
    const next = { ...p, ...patch };
    save(next);
    return next;
  });
}

export function getProfile(): Profile {
  load();
  return profileStore.get();
}

export function useProfile(): Profile {
  const p = useStore(profileStore, blank);
  const [, force] = useState(0);
  useEffect(() => {
    if (!loaded) {
      load();
      force((n) => n + 1);
    }
  }, []);
  return p;
}

export function contactFromProfile(p: Profile): ContactCard {
  const c: ContactCard = { name: p.name || "Someone", avatar: p.avatar };
  if (p.include.phone && p.phone) c.phone = p.phone;
  if (p.include.email && p.email) c.email = p.email;
  if (p.include.instagram && p.instagram) c.instagram = p.instagram;
  if (p.include.linkedin && p.linkedin) c.linkedin = p.linkedin;
  if (p.include.website && p.website) c.website = p.website;
  if (p.include.links && p.links.length) c.links = p.links.filter((l) => l.url);
  return c;
}
