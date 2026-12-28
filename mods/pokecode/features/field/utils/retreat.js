import { route, tileCenter, tileOf, walkable } from "../field.js";
import { openRun } from "./clip.js";
import { RESIDENT, TRAINER, WALKER, apart, walking } from "./bodies.js";
import { clearOf, gapAhead, lineOpen, restSpots } from "./heel.js";
import { gridKey, lengthOf, openAt, pathBetween, walkDistances } from "./stroll.js";

export const NEAR = 124;
export const SAME_PX = 0.5;
const MAX_WALK = 200;
const CHECKS = 2;
const LEDGE = 32;
const STILL = new Set(["camp", "waking"]);

const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

export function freeFor(trainer, species, herd, ctx) {
  const id = `follower:${trainer.key}`;
  const trainers = [...herd.trainers.values()].filter((other) => other.key !== trainer.key);
  const mascots = [...herd.followers.values()].filter((other) => other.id !== id && !other.hidden);
  const seated = [...herd.creatures.values()].filter((other) => STILL.has(other.mode));
  const ground = (point) => walkable(ctx.mask, point) && openAt(ctx, point);
  const open = (point) =>
    ground(point) &&
    trainers.every(
      (other) => apart(point, WALKER, other.pos, TRAINER, 0) && clearOf(point, other.pos, species)
    );
  const alone = (point) =>
    open(point) &&
    mascots.every((other) => apart(point, WALKER, other.pos, WALKER, 0)) &&
    seated.every((other) => apart(point, WALKER, other.pos, RESIDENT, 0));
  return { ground, open, alone };
}

function distancesFrom(ctx, from) {
  const found = walkDistances(ctx, from, { ledge: LEDGE, limit: MAX_WALK });
  if (found) return found;
  return (point) => (lineOpen(ctx, from, point) ? distance(from, point) : Infinity);
}

/**
 * @param {{ x: number, y: number }} from
 * @param {{ x: number, y: number }} to
 * @returns {{ x: number, y: number }[] | null}
 */
function shortPath(ctx, from, to) {
  if (distancesFrom(ctx, from)(to) > MAX_WALK) return null;
  const path = pathBetween(ctx, from, to);
  return path !== null && lengthOf(from, path) <= MAX_WALK ? path : null;
}

export function spotsFor(trainer, species, herd, ctx) {
  const { ground, open, alone } = freeFor(trainer, species, herd, ctx);
  const all = restSpots(trainer, species);
  const close = all.filter((spot) => distance(spot, trainer.pos) <= NEAR);
  const reach = distancesFrom(ctx, trainer.pos);
  const tiers = [
    () => close.filter(alone),
    () => close.filter(open),
    () => all.filter((spot) => distance(spot, trainer.pos) > NEAR && alone(spot)),
    () => all.filter(open),
    () => all.filter(ground),
  ];
  const lined = (spot) => lineOpen(ctx, trainer.pos, spot);
  const usable = (spot) => lined(spot) || reach(spot) <= MAX_WALK;
  const rank = (spot) => {
    const away = distance(spot, trainer.pos);
    if (away > NEAR) return away;
    return Number(!lined(spot));
  };
  for (const tier of tiers) {
    const found = tier().filter(usable);
    if (found.length > 0) return [...found].sort((a, b) => rank(a) - rank(b));
  }
  return [];
}

function walkTo(walker, spots, ctx) {
  const reach = distancesFrom(ctx, walker);
  const near = spots.filter((spot) => distance(walker, spot) <= MAX_WALK);
  const straight = near.find((spot) => lineOpen(ctx, walker, spot));
  if (straight) return [straight];
  const around = near.filter((spot) => reach(spot) <= MAX_WALK);
  for (const spot of [...around].sort((a, b) => reach(a) - reach(b)).slice(0, CHECKS)) {
    const path = shortPath(ctx, walker, spot);
    if (path) return path;
  }
  return null;
}

function anyWay(walker, spots, ctx) {
  for (const spot of spots) {
    const path = wayBetween(ctx, walker, spot);
    if (path && lengthOf(walker, path) <= MAX_WALK) return path;
  }
  return null;
}

export function approach(follower, trainer, spots, ctx) {
  if (!ctx.stroll || follower.hidden) return [];
  const under = stacked(follower, trainer);
  const limit = under ? Infinity : distance(follower.pos, trainer.pos);
  const gains = spots.filter(
    (spot) => distance(follower.pos, spot) > SAME_PX && distance(spot, trainer.pos) < limit
  );
  const way = walkTo(follower.pos, gains, ctx);
  if (way) return way;
  if (under) return anyWay(follower.pos, gains, ctx) ?? [];
  return distance(follower.pos, trainer.pos) > MAX_WALK ? [] : null;
}

export function detour(follower, next, ctx) {
  if (lineOpen(ctx, follower.pos, next) || lineOpen(ctx, next, follower.pos)) return;
  const path = pathBetween(ctx, follower.pos, next);
  if (path !== null) follower.trail.splice(0, 1, ...path);
}

export function wayBetween(ctx, from, to) {
  const centred = () => {
    const centre = tileCenter(ctx.mask, tileOf(ctx.mask, from));
    const rest = route(ctx.mask, centre, to);
    return rest && [centre, ...rest];
  };
  for (const way of [() => pathBetween(ctx, from, to), () => route(ctx.mask, from, to), centred]) {
    const found = way() ?? [];
    const path = found.filter((point, at) => at > 0 || distance(from, point) > SAME_PX);
    if (path.length && openRun(ctx.mask, from, path[0])) return path;
  }
  return null;
}

export function steer(follower, from, to, ctx) {
  if (openRun(ctx.mask, from, to)) return to;
  const path = wayBetween(ctx, from, to);
  if (path === null) return null;
  follower.trail.unshift(...path.slice(1, -1));
  return path[0];
}

export function idle(follower, trainer, now) {
  if (follower.heldAt === now || walking(follower, now) || walking(trainer, now)) return false;
  return trainer.legs.length === 0 && (now >= follower.holdUntil || stacked(follower, trainer));
}

export function stacked(follower, trainer) {
  return follower.hidden || !clearOf(follower.pos, trainer.pos, follower.species);
}

export function misplaced(follower, trainer) {
  return stacked(follower, trainer) || distance(follower.pos, trainer.pos) > NEAR;
}

export function giveUp(follower, trainer, search) {
  follower.stuck = search;
  if (follower.hidden || !stacked(follower, trainer)) return false;
  follower.hidden = true;
  follower.leg = null;
  return true;
}

export function along(point, { from, to }) {
  const length = distance(from, to) || 1;
  return ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length;
}

export function passed(follower, leg, ctx) {
  if (follower.trail.length > 0 || follower.leg !== null) return false;
  return along(follower.pos, leg) > 0 && lineOpen(ctx, follower.pos, leg.to);
}

export function headOn(follower, leg, ctx) {
  if (lineOpen(ctx, follower.pos, leg.from) || along(follower.pos, leg) <= 0) return false;
  return openRun(ctx.mask, follower.pos, leg.to);
}

export function cutsIn(follower, leg, ctx) {
  if (follower.trail.length > 0 || follower.leg !== null) return false;
  const normal = gapAhead(leg.from, leg.to, follower.species);
  return distance(follower.pos, leg.from) > normal && lineOpen(ctx, follower.pos, leg.to);
}

export function inSight(from, points, ctx) {
  const first = points.findIndex(
    (point) => lineOpen(ctx, from, point) || lineOpen(ctx, point, from)
  );
  return first < 0 ? [] : points.slice(first);
}

export function searchKey(trainer, herd, ctx) {
  const camp = ctx.maps.camp?.walk ? gridKey({ ...ctx, herd }) : "";
  const others = [...herd.trainers.values(), ...herd.followers.values()]
    .filter((other) => other !== trainer && other.lead !== trainer.key)
    .map((other) => `${Math.round(other.pos.x)}:${Math.round(other.pos.y)}`);
  return `${trainer.pos.x},${trainer.pos.y},${camp},${others.join(";")}`;
}
