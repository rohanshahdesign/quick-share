"use client";

/** Which side of the screen a contact vector (screen space, unit) points at. */
export function sideOf(dir: { x: number; y: number }): "left" | "right" | "top" | "bottom" {
  return Math.abs(dir.x) >= Math.abs(dir.y) ? (dir.x > 0 ? "right" : "left") : dir.y > 0 ? "bottom" : "top";
}

/**
 * Point on the viewport edge in the direction of `dir` from the centre:
 * where the other phone touched us.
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
