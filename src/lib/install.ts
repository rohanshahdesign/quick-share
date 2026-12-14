"use client";

import { createStore, useStore } from "./store";

/**
 * PWA install prompt. Chrome/Edge/Samsung Internet fire `beforeinstallprompt`
 * when the app is installable; we hold on to it and call prompt() from our own
 * button, which opens the browser's real install dialog. Safari (iOS) and
 * Firefox have no API, so for them we show short instructions instead.
 *
 * An inline script in the root layout captures the event into
 * window.__tapInstallEvent before React hydrates, so we can't miss it.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallMode = "prompt" | "ios" | "firefox" | "none";
export type InstallReason = "shared" | "paste";

interface InstallState {
  ready: boolean;
  installed: boolean;
  mode: InstallMode;
  /** Why we're showing the card now; null = not showing. */
  reason: InstallReason | null;
}

const DISMISS_KEY = "tap.install.dismissedAt";
const SHARED_KEY = "tap.install.hasShared";
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

const store = createStore<InstallState>({ ready: false, installed: false, mode: "none", reason: null });
let deferred: BeforeInstallPromptEvent | null = null;
let started = false;
/** What we'd like to show for, kept even while the browser isn't ready yet. */
let wanted: InstallReason | null = null;

function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: minimal-ui)").matches ||
    (navigator as any).standalone === true
  );
}

function platformMode(): InstallMode {
  if (deferred) return "prompt";
  const ua = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (iOS) return "ios";
  if (/Android/.test(ua) && /Firefox/.test(ua)) return "firefox";
  return "none";
}

function snoozed(): boolean {
  const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
  return Date.now() - at < SNOOZE_MS;
}

function refresh() {
  const installed = isStandalone();
  const mode = platformMode();
  store.set({ ready: true, installed, mode, reason: installed || mode === "none" || snoozed() ? null : wanted });
}

export function initInstall() {
  if (started || typeof window === "undefined") return;
  started = true;
  const w = window as any;
  if (w.__tapInstallEvent) deferred = w.__tapInstallEvent;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // hide Chrome's mini-infobar; our card replaces it
    deferred = e as BeforeInstallPromptEvent;
    refresh();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    store.set({ ...store.get(), installed: true, reason: null });
  });
  wanted = localStorage.getItem(SHARED_KEY) ? "shared" : null;
  refresh();
}

/** Call after the first successful share: that's when the value is obvious. */
export function markShared() {
  if (typeof window === "undefined" || localStorage.getItem(SHARED_KEY)) return;
  localStorage.setItem(SHARED_KEY, "1");
  wanted = wanted ?? "shared";
  refresh();
}

/** Someone used Paste: nudge that sharing straight from apps is faster. */
export function nudgeAfterPaste() {
  if (typeof window === "undefined") return;
  const mode = platformMode();
  if (mode !== "prompt" && mode !== "firefox") return; // share-target exists on Android only
  wanted = "paste";
  refresh();
}

export function dismissInstall() {
  localStorage.setItem(DISMISS_KEY, String(Date.now()));
  wanted = null;
  store.set({ ...store.get(), reason: null });
}

/** Opens the browser's own install dialog. Returns true if accepted. */
export async function promptInstall(): Promise<boolean> {
  const ev = deferred;
  if (!ev) return false;
  deferred = null; // each event can only prompt once
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  if (outcome === "accepted") store.set({ ...store.get(), installed: true, reason: null });
  else dismissInstall();
  return outcome === "accepted";
}

export const useInstall = () => useStore(store, { ready: false, installed: false, mode: "none", reason: null });

/** Inline, pre-hydration capture of the install event. */
export const INSTALL_CAPTURE_SCRIPT = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__tapInstallEvent=e;});`;
