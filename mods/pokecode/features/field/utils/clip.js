import { walkable } from "../field.js";

const SAMPLES_PER_TILE = 8;
const SAMPLES_PER_TILE_EXACT = 32;

export function openRun(mask, from, to) {
  return clipRun(mask, from, to, SAMPLES_PER_TILE_EXACT).whole;
}

export function clipRun(mask, from, to, samples = SAMPLES_PER_TILE) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (mask.tile / samples)));
  let end = from;
  let inside = false;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const point = { x: from.x + dx * t, y: from.y + dy * t };
    const open = walkable(mask, point);
    if (inside && !open) return { end, whole: false };
    inside = inside || open;
    end = point;
  }
  return { end: to, whole: true };
}
