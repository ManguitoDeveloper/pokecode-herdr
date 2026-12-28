import { dirRow, walkable } from "../field.js";
import { CELL, where } from "./bodies.js";
import { clearOf, lineOpen } from "./heel.js";
import { NEAR, freeFor, wayBetween } from "./retreat.js";
import { legMs, lengthOf, openAt } from "./stroll.js";

const LOOK_AHEAD = 160;
const FARTHEST = 96;
const WALK_AROUND = 224;

function ahead(from, legs) {
  const points = [];
  let start = from;
  let left = LOOK_AHEAD;
  for (const to of legs) {
    const length = Math.hypot(to.x - start.x, to.y - start.y);
    const reach = Math.min(length, left);
    for (let n = 1; n <= Math.ceil(reach / CELL); n++) {
      const done = Math.min(n * CELL, reach);
      points.push({
        x: start.x + ((to.x - start.x) * done) / length,
        y: start.y + ((to.y - start.y) * done) / length,
      });
    }
    left -= reach;
    if (left <= 0) break;
    start = to;
  }
  return points;
}

const SWINGS = [4, -4, 3, -3, 5, -5, 2, -2, 6, -6, 1, -1, 7, -7, 8];

function sideSpots(from, to, at) {
  const heading = Math.atan2(to.y - from.y, to.x - from.x);
  const spots = [];
  for (let far = CELL * 2; far <= FARTHEST; far += CELL) {
    for (const swing of SWINGS) {
      const angle = heading + (swing * Math.PI) / 8;
      spots.push({
        x: at.x + Math.round(Math.cos(angle) * far),
        y: at.y + Math.round(Math.sin(angle) * far),
      });
    }
  }
  return spots;
}

function walkAround(trainer, from, spots, ctx) {
  const short = (start, to) => {
    const path = wayBetween(ctx, start, to);
    return path !== null && lengthOf(start, path) <= WALK_AROUND ? path : null;
  };
  const nearby = (spot) => Math.hypot(spot.x - trainer.pos.x, spot.y - trainer.pos.y) <= NEAR;
  for (const spot of [...spots.filter(nearby), ...spots.filter((other) => !nearby(other))]) {
    const way = short(from, spot);
    if (way && (nearby(spot) || short(spot, trainer.pos))) return way;
  }
  return null;
}

/**
 * @param {{ x: number, y: number }[]} legs
 * @returns {number}
 */
export function makeWay(trainer, legs, ctx) {
  const mascot = ctx.herd.followers.get(`follower:${trainer.key}`);
  if (!mascot || mascot.hidden || legs.length === 0) return 0;
  const path = ahead(trainer.pos, legs);
  const passes = (spot) => path.every((point) => clearOf(spot, point, mascot.species));
  const from = where(mascot, ctx.now);
  if (passes(from) && passes(mascot.pos)) return 0;
  const free = (spot) => walkable(ctx.mask, spot) && openAt(ctx, spot);
  const { alone } = freeFor(trainer, mascot.species, ctx.herd, ctx);
  const spots = sideSpots(trainer.pos, legs[0], from).filter(passes);
  const reached = (open) => spots.find((spot) => open(spot) && lineOpen(ctx, from, spot));
  const straight = reached(alone) ?? reached(free);
  const way = straight ? [straight] : walkAround(trainer, from, spots.filter(free), ctx);
  if (!way) return 0;
  const [to] = way;
  mascot.leg = { from, to, start: ctx.now, end: ctx.now + legMs(from, to, ctx.trainerSpeed) };
  mascot.row = dirRow(to.x - from.x, to.y - from.y);
  mascot.pos = to;
  mascot.dest = way[way.length - 1];
  mascot.trail = way.slice(0, -1);
  mascot.final = false;
  mascot.resting = true;
  return Math.round((lengthOf(from, way) / ctx.trainerSpeed) * 1000);
}
