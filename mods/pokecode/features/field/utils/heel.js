import { walkable } from "../field.js";
import { openRun } from "./clip.js";
import { CELL, SEEN_MASCOT, SEEN_TRAINER } from "./bodies.js";
import { lengthOf, openAt } from "./stroll.js";

const HALF_QUARTER = Math.PI / 4;
const AHEAD_ROW = 2;
const DIRECTIONS = 8;
const AIR = 2;
const EPSILON = 1;
const SWINGS = [0, 1, -1, 2, -2, 3, -3, 4];
const BETWEEN = [0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 3.5, -3.5];
const FARTHER = [0, 8, 16, 32, 48, 64, 96, 128];
const LEDGE_STEPS = 4;
const EXTRA_STEPS = 8;

function room(species) {
  const mascot = SEEN_MASCOT[species] ?? SEEN_MASCOT["0098"];
  return {
    left: SEEN_TRAINER.left - mascot.right - AIR,
    right: SEEN_TRAINER.right - mascot.left + AIR,
    top: SEEN_TRAINER.top - mascot.bottom - AIR,
    bottom: SEEN_TRAINER.bottom - mascot.top + AIR,
  };
}

function exitShare(start, step, low, high) {
  if (step > 0) return (high - start) / step;
  if (step < 0) return (low - start) / step;
  return Infinity;
}

function leaving(rect, inside, toward) {
  return Math.min(
    exitShare(inside.x, toward.x - inside.x, rect.left, rect.right),
    exitShare(inside.y, toward.y - inside.y, rect.top, rect.bottom)
  );
}

export function clearOf(point, trainerPos, species) {
  const rect = room(species);
  const dx = point.x - trainerPos.x;
  const dy = point.y - trainerPos.y;
  return (
    dx <= rect.left + EPSILON ||
    dx >= rect.right - EPSILON ||
    dy <= rect.top + EPSILON ||
    dy >= rect.bottom - EPSILON
  );
}

function reach(unit, species) {
  return leaving(room(species), { x: 0, y: 0 }, unit);
}

export function gapAhead(from, to, species) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length === 0) return 0;
  return reach({ x: (from.x - to.x) / length, y: (from.y - to.y) / length }, species);
}

/**
 * @param {{ x: number, y: number }} from
 * @param {{ x: number, y: number }[]} points
 * @param {string} species
 * @returns {{ x: number, y: number }[]}
 */
export function cutBefore(from, points, species) {
  const nodes = [from, ...points];
  const end = nodes[nodes.length - 1];
  const rect = room(species);
  const local = (point) => ({ x: point.x - end.x, y: point.y - end.y });
  for (let at = nodes.length - 2; at >= 0; at--) {
    if (!clearOf(nodes[at], end, species)) continue;
    const inside = local(nodes[at + 1]);
    const toward = local(nodes[at]);
    const share = leaving(rect, inside, toward);
    const spot = {
      x: end.x + inside.x + (toward.x - inside.x) * share,
      y: end.y + inside.y + (toward.y - inside.y) * share,
    };
    return [...nodes.slice(1, at + 1), spot];
  }
  return [];
}

function pointAlong(path, arc) {
  let left = arc;
  for (let n = 1; n < path.length; n++) {
    const length = Math.hypot(path[n].x - path[n - 1].x, path[n].y - path[n - 1].y);
    if (left < length) {
      const share = Math.max(0, left) / length;
      return {
        x: path[n - 1].x + (path[n].x - path[n - 1].x) * share,
        y: path[n - 1].y + (path[n].y - path[n - 1].y) * share,
      };
    }
    left -= length;
  }
  return path[path.length - 1];
}

function contacts(walk, delay) {
  let found = 0;
  for (let arc = 0; arc <= walk.length + delay; arc += CELL) {
    const follower = pointAlong(walk.follower, arc - delay);
    if (!clearOf(follower, pointAlong(walk.trainer, arc), walk.species)) found++;
  }
  return found;
}

/**
 * @param {{ trainer: { x: number, y: number }[], follower: { x: number, y: number }[], length: number, species: string }} walk
 * @param {number} least
 */
export function clearDelay(walk, least) {
  let best = least;
  let fewest = contacts(walk, least);
  for (let step = 1; step <= EXTRA_STEPS && fewest > 0; step++) {
    const delay = least + step * CELL;
    const found = contacts(walk, delay);
    if (found >= fewest) continue;
    best = delay;
    fewest = found;
  }
  return best;
}

export function walkOf(follower, trainer, leg) {
  const stops = [leg.from, leg.to, ...trainer.legs];
  const gaps = stops.slice(1).map((to, index) => gapAhead(stops[index], to, follower.species));
  const route = [...follower.trail, ...stops.slice(1)];
  return {
    gap: Math.max(...gaps),
    trainer: stops,
    follower: [follower.pos, ...cutBefore(follower.pos, route, follower.species)],
    length: lengthOf(leg.from, stops.slice(1)),
    species: follower.species,
  };
}

export function lineOpen(ctx, from, to) {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / CELL);
  let reached = openAt(ctx, from);
  for (let n = 1; n <= steps; n++) {
    const point = {
      x: from.x + ((to.x - from.x) * n) / steps,
      y: from.y + ((to.y - from.y) * n) / steps,
    };
    if (!walkable(ctx.mask, point)) return false;
    const open = openAt(ctx, point);
    if (!open && (reached || n > LEDGE_STEPS)) return false;
    reached = reached || open;
  }
  return reached && openRun(ctx.mask, from, to);
}

function behindUnit(row, swing) {
  const facing = ((AHEAD_ROW - row + DIRECTIONS) % DIRECTIONS) * HALF_QUARTER;
  const angle = facing + Math.PI + swing * HALF_QUARTER;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

export function restSpots(trainer, species) {
  return FARTHER.flatMap((farther) =>
    [...SWINGS, ...BETWEEN].map((swing) => {
      const unit = behindUnit(trainer.row, swing);
      const length = reach(unit, species) + farther;
      return {
        x: trainer.pos.x + Math.round(unit.x * length),
        y: trainer.pos.y + Math.round(unit.y * length),
      };
    })
  );
}

export function restSpot(trainer, species, open) {
  return restSpots(trainer, species).find((spot) => open(spot)) ?? null;
}
