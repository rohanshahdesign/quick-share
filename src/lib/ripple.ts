"use client";

import { createStore } from "./store";

export type RippleKind = "contact" | "sweep";

export interface Ripple {
  id: number;
  x: number;
  y: number;
  kind: RippleKind;
}

export const rippleStore = createStore<Ripple[]>([]);
let n = 0;

/**
 * Point on the viewport edge in the direction of `dir` (unit vector in screen
 * space) from the centre: where the other phone touched us.
 */
export function edgePoint(dir: { x: number; y: number }): { x: number; y: number } {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const cx = w / 2;
  const cy = h / 2;
  const tx = dir.x === 0 ? Infinity : (dir.x > 0 ? w - cx : -cx) / dir.x;
  const ty = dir.y === 0 ? Infinity : (dir.y > 0 ? h - cy : -cy) / dir.y;
  const t = Math.min(tx, ty);
  return { x: cx + dir.x * t, y: cy + dir.y * t };
}

export function centerOf(el: Element | null): { x: number; y: number } {
  if (!el) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export function ripple(at: { x: number; y: number }, kind: RippleKind) {
  const id = ++n;
  rippleStore.set((list) => [...list, { id, x: at.x, y: at.y, kind }]);
  return id;
}

export function removeRipple(id: number) {
  rippleStore.set((list) => list.filter((r) => r.id !== id));
}

/** Duration of the sweep before it has visually crossed the screen. */
export const SWEEP_COVER_MS = 1050;
