import { dirRow, trainerRow } from "../field.js";
import { DEFAULT_ID, harnessOf, mascotOf } from "../../../shared/lib/harness/harness.js";
import { chainStart, place, walking, where } from "./bodies.js";
import { clearDelay, cutBefore, lineOpen, walkOf } from "./heel.js";
import {
  detour,
  giveUp,
  idle,
  misplaced,
  searchKey,
  spotsFor,
  stacked,
  approach,
  cutsIn,
  inSight,
} from "./retreat.js";
import { legMs, lengthOf } from "./stroll.js";

const SAME_PX = 0.5;

function followerId(leadKey) {
  return `follower:${leadKey}`;
}

const gap = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

const near = (a, b) => gap(a, b) <= SAME_PX;

function speciesOf(trainer) {
  const mascot = mascotOf(harnessOf(trainer.harness)) ?? mascotOf(harnessOf(DEFAULT_ID));
  return mascot.species;
}

function faceTrainer(follower, trainer, now) {
  const at = where(trainer, now);
  if (near(follower.pos, at)) return trainer.row;
  return trainerRow(at.x - follower.pos.x, at.y - follower.pos.y);
}

function remember(follower, point) {
  const last = follower.trail.at(-1);
  if (last) {
    if (!near(last, point)) follower.trail.push(point);
    return;
  }
  if (follower.leg !== null || !near(follower.pos, point)) follower.trail.push(point);
}

function along(point, { from, to }) {
  const length = gap(from, to) || 1;
  return ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length;
}

function passed(follower, leg, ctx) {
  if (follower.trail.length > 0 || follower.leg !== null) return false;
  return along(follower.pos, leg) > 0 && lineOpen(ctx, follower.pos, leg.to);
}

function joinAt(follower, point, ctx) {
  remember(follower, point);
  const [next] = follower.trail;
  if (follower.leg !== null || !next || !ctx.maps.camp?.walk) return;
  detour(follower, next, ctx);
}

function crossingAt(follower, leg, ctx) {
  return leg.start + Math.ceil((along(follower.pos, leg) / ctx.trainerSpeed) * 1000);
}

function turnToward(follower, trainer, now) {
  if (follower.leg !== null) return false;
  const row = faceTrainer(follower, trainer, now);
  const turned = row !== follower.row;
  follower.row = row;
  return turned;
}

function holdFor(follower, trainer, ctx) {
  const { leg } = trainer;
  const through = passed(follower, leg, ctx);
  const cuts = !through && cutsIn(follower, leg, ctx);
  if (!through && !cuts) joinAt(follower, leg.from, ctx);
  if (follower.leg !== null) return 0;
  follower.crossAt = through ? crossingAt(follower, leg, ctx) : 0;
  const walk = walkOf(follower, trainer, leg);
  const behind = cuts ? gap(follower.pos, leg.from) : lengthOf(follower.pos, follower.trail);
  const lag = through ? -along(follower.pos, leg) : behind;
  const delay = clearDelay(walk, Math.max(0, walk.gap - lag));
  return leg.start + Math.round((delay / ctx.trainerSpeed) * 1000);
}

function abandonRest(follower) {
  follower.resting = false;
  follower.trail = [];
}

function observe(follower, trainer, ctx) {
  const leg = trainer.leg;
  if (leg === null || leg === follower.seen) return false;
  follower.seen = leg;
  if (follower.resting) {
    place(follower, where(follower, ctx.now), "halt");
    follower.leg = null;
    abandonRest(follower);
  }
  if (follower.stopped) follower.trail = inSight(follower.pos, follower.trail, ctx);
  follower.stopped = false;
  follower.holdUntil = holdFor(follower, trainer, ctx);
  follower.dest = leg.to;
  follower.final = trainer.legs.length === 0;
  return true;
}

function forgetReached(follower) {
  while (follower.trail.length > 0 && near(follower.trail[0], follower.pos)) follower.trail.shift();
}

function ahead(follower, from) {
  if (follower.dest === null) return [];
  const path = [...follower.trail, follower.dest];
  const route = follower.final ? cutBefore(from, path, follower.species) : path;
  return route.filter((point) => !near(point, from));
}

function legTo(follower, to, { from, start, ctx }) {
  follower.leg = { from, to, start, end: start + legMs(from, to, ctx.trainerSpeed) };
  follower.row = dirRow(to.x - from.x, to.y - from.y);
  follower.pos = to;
  follower.hidden = false;
}

function redirect(follower, ctx) {
  const from = where(follower, ctx.now);
  const route = ahead(follower, from);
  if (route.length === 0 || near(route[0], follower.leg.to)) return false;
  legTo(follower, route[0], { from, start: ctx.now, ctx });
  return true;
}

function proceed(follower, trainer, ctx) {
  if (ctx.now < follower.holdUntil) return turnToward(follower, trainer, ctx.now);
  forgetReached(follower);
  const route = ahead(follower, follower.pos);
  if (route.length === 0) {
    follower.resting = false;
    if (follower.leg === null) return false;
    follower.leg = null;
    follower.row = faceTrainer(follower, trainer, ctx.now);
    return true;
  }
  const start = chainStart(follower.leg ?? { end: follower.holdUntil }, ctx.now);
  legTo(follower, route[0], { from: follower.pos, start, ctx });
  return true;
}

export function stopFollower(follower, trainer, now) {
  follower.dest = null;
  follower.holdUntil = 0;
  follower.crossAt = 0;
  follower.stopped = true;
  if (follower.resting) abandonRest(follower);
  if (follower.leg === null) return false;
  place(follower, where(follower, now), "halt");
  follower.leg = null;
  follower.row = faceTrainer(follower, trainer, now);
  return true;
}

function setOut(follower, trainer, way, ctx) {
  follower.seen = trainer.leg;
  follower.dest = way[way.length - 1];
  follower.trail = way.slice(0, -1);
  follower.final = false;
  follower.resting = true;
  legTo(follower, way[0], { from: follower.pos, start: ctx.now, ctx });
}

function jumpTo(follower, trainer, spot, ctx) {
  follower.seen = trainer.leg;
  follower.dest = null;
  follower.trail = [];
  follower.leg = null;
  follower.hidden = false;
  place(follower, spot, "drop");
  follower.row = faceTrainer(follower, trainer, ctx.now);
}

function makeRoom(follower, trainer, herd, ctx) {
  if (!idle(follower, trainer, ctx.now) || !misplaced(follower, trainer)) return false;
  const search = { mask: ctx.mask, key: searchKey(trainer, herd, ctx) };
  if (follower.stuck?.mask === search.mask && follower.stuck.key === search.key) return false;
  const spots = spotsFor(trainer, follower.species, herd, ctx);
  const better =
    spots.length > 0 &&
    (stacked(follower, trainer) || gap(spots[0], trainer.pos) < gap(follower.pos, trainer.pos));
  const way = better ? approach(follower, trainer, spots, ctx) : null;
  if (way === null) return giveUp(follower, trainer, search);
  if (way.length > 0) setOut(follower, trainer, way, ctx);
  if (way.length === 0) jumpTo(follower, trainer, spots[0], ctx);
  return true;
}

function keepUp(follower, trainer, ctx) {
  if (trainer.halted) {
    if (!follower.resting) return stopFollower(follower, trainer, ctx.now);
    return !walking(follower, ctx.now) && proceed(follower, trainer, ctx);
  }
  const fresh = observe(follower, trainer, ctx);
  if (!walking(follower, ctx.now)) return proceed(follower, trainer, ctx);
  return fresh && redirect(follower, ctx);
}

function advance(follower, trainer, herd, ctx) {
  const moved = keepUp(follower, trainer, ctx);
  return makeRoom(follower, trainer, herd, ctx) || moved;
}

function placed(trainer, herd, ctx) {
  const species = speciesOf(trainer);
  const spot = spotsFor(trainer, species, herd, ctx)[0] ?? null;
  const follower = {
    id: followerId(trainer.key),
    lead: trainer.key,
    species,
    pos: spot ?? trainer.pos,
    hidden: spot === null,
    holdUntil: 0,
    crossAt: 0,
    resting: false,
    stopped: false,
    stuck: null,
    row: 0,
    leg: null,
    trail: [],
    dest: null,
    final: true,
    seen: null,
    resets: trainer.resets ?? 0,
  };
  follower.row = faceTrainer(follower, trainer, ctx.now);
  return follower;
}

function outdated(follower, trainer, ctx) {
  if (follower === undefined || follower.resets !== (trainer.resets ?? 0)) return true;
  return !ctx.stroll && follower.leg !== null;
}

function follow(herd, trainer, ctx) {
  const id = followerId(trainer.key);
  const follower = herd.followers.get(id);
  if (outdated(follower, trainer, ctx)) {
    herd.followers.set(id, placed(trainer, herd, ctx));
    return true;
  }
  const species = speciesOf(trainer);
  const reskinned = follower.species !== species;
  follower.species = species;
  return advance(follower, trainer, herd, ctx) || reskinned;
}

export function followTrainers(herd, ctx) {
  let changed = false;
  for (const [id, follower] of herd.followers) {
    if (herd.trainers.has(follower.lead)) continue;
    herd.followers.delete(id);
    changed = true;
  }
  for (const trainer of herd.trainers.values()) {
    if (follow(herd, trainer, ctx)) changed = true;
  }
  return changed;
}
