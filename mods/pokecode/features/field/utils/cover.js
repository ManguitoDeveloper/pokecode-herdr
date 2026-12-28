import { campRect, within } from "../field.js";
import { walking, where } from "./bodies.js";
import { walkersOf } from "./order.js";
import { snapSize } from "./pixel-box.js";

const DEPTH_BY_BUSH = Object.freeze({ 1: 12, 2: 16 });
const AFTER_MS = 1;

export function depthAt(grid, point) {
  if (within(campRect(grid), point)) return 0;
  const row = grid.bush[Math.floor(point.y / grid.tile)];
  return DEPTH_BY_BUSH[row?.[Math.floor(point.x / grid.tile)]] ?? 0;
}

export function footDepth(grid, actor, now, atEnd = false) {
  if (actor.held || now < actor.hopUntil) return 0;
  return depthAt(grid, atEnd ? actor.pos : where(actor, now));
}

export function cutOf({ depth, anchor, height, zoom }) {
  if (depth === 0) return height;
  return Math.min(height, Math.max(0, anchor - snapSize(depth, zoom)));
}

/**
 * @param {{ grid: any, actor: any, mark: string, look: { size: number[], anchor: number[] }, zoom: number, now: number, atEnd: boolean }} walker
 */
export function coverOf({ grid, actor, mark, look, zoom, now, atEnd }) {
  if (!grid.bush) return {};
  const cutAt = (at) =>
    cutOf({
      depth: footDepth(grid, actor, at, atEnd),
      anchor: look.anchor[1],
      height: look.size[1],
      zoom,
    });
  return { mark, cutAt, cut: cutAt(now) };
}

function tileEdges(from, to, tile) {
  if (from === to) return [];
  const found = [];
  const last = Math.floor(Math.max(from, to) / tile);
  for (let line = Math.ceil(Math.min(from, to) / tile); line <= last; line++)
    found.push((line * tile - from) / (to - from));
  return found;
}

function crossings(grid, leg) {
  const { from, to, start, end } = leg;
  const marks = [
    0,
    ...tileEdges(from.x, to.x, grid.tile),
    ...tileEdges(from.y, to.y, grid.tile),
    1,
  ];
  const steps = [...new Set(marks)].sort((a, b) => a - b);
  const depths = steps.slice(1).map((step, at) => {
    const middle = (steps[at] + step) / 2;
    return depthAt(grid, {
      x: from.x + (to.x - from.x) * middle,
      y: from.y + (to.y - from.y) * middle,
    });
  });
  return steps
    .slice(1, -1)
    .filter((_step, at) => depths[at] !== depths[at + 1])
    .map((step) => start + step * (end - start) + AFTER_MS);
}

export function coverTimes(grid, herd, now) {
  if (!grid?.bush) return [];
  return walkersOf(herd)
    .filter(({ actor }) => !actor.hidden && walking(actor, now))
    .flatMap(({ actor }) => crossings(grid, actor.leg))
    .filter((at) => at > now);
}
