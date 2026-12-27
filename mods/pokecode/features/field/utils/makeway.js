import { dirRow, walkable } from "../field.js";
import { CELL, where } from "./bodies.js";
import { clearOf, lineOpen } from "./heel.js";
import { freeFor } from "./retreat.js";
import { legMs, openAt } from "./stroll.js";

const LOOK_AHEAD = 160;
const FARTHEST = 96;

function ahead(from, legs) {
  const points = [];
  let start = from;
  let left = LOOK_AHEAD;
  for (const to of legs) {
    const length = Math.hypot(to.x - start.x, to.y - start.y);
    const reach = Math.min(length, left);
    for (let done = CELL; done <= reach; done += CELL) {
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
  const to = reached(alone) ?? reached(free);
  if (!to) return 0;
  const wait = legMs(from, to, ctx.trainerSpeed);
  mascot.leg = { from, to, start: ctx.now, end: ctx.now + wait };
  mascot.row = dirRow(to.x - from.x, to.y - from.y);
  mascot.pos = to;
  mascot.dest = to;
  mascot.trail = [];
  mascot.final = false;
  mascot.resting = true;
  return wait;
}
