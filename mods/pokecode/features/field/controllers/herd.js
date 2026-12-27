import { animFor, beatFile, choose, plan as planBeats } from "../utils/behavior.js";
import {
  bounds,
  campExit,
  campRooms,
  campSlots,
  dirRow,
  nearestWalkable,
  pick,
  route,
  tidy,
  trainerRow,
  trainerSpots,
  walkable,
} from "../field.js";
import { APPEAR_MS, chainStart, footY, place, walking, where } from "../utils/bodies.js";
import { creatureSpeed, trainerSpeed } from "../utils/gait.js";
import { newStroll, strollTrainers } from "../utils/stroll.js";
import { followTrainers } from "../utils/follower.js";
import { makeWay } from "../utils/makeway.js";
import { clipRun } from "../utils/clip.js";
import { shapeOf } from "../utils/shape.js";
import { isGuestKey, keyOfHelper, typeOfKey } from "../../../shared/lib/roster/teams.js";
import { harnessAt } from "../../../shared/lib/harness/harness.js";

const UNKNOWN = "unknown";
const ATTACK = "attack";
export const FADE_MS = 400;
const DROP_PAUSE_MS = 1000;
const VISIT_TILES = 12;
const STAND_TILES = 2;
const STAND_TRIES = 4;
const TURN_MS = 2000;
const ROAM_TILES = 30;
const MIN_LEG_MS = 50;
const SPILL_X = 12;
const SEAT_WIDTH = 48;
const MAX_NEED = 2.2;
export const PET_MS = 1200;
export const HOP_MS = 180;
const NO_SAYS = new Map();
const OUT = new Set(["leaving", "roam-walk", "roam-idle"]);
const CARRY_BLOCKED = new Set(["camp", "waking", "emerging", "fading"]);
const AT_CAMP = new Set(["camp", "waking"]);
const BEAT_MODES = new Set(["roam-idle", "waking"]);

export function createHerd() {
  return {
    creatures: new Map(),
    trainers: new Map(),
    followers: new Map(),
    overflow: 0,
    quietUntil: 0,
    grid: null,
    base: null,
  };
}

export function legMs(from, to, pixelsPerSecond) {
  return Math.max(
    MIN_LEG_MS,
    Math.round((Math.hypot(to.x - from.x, to.y - from.y) / pixelsPerSecond) * 1000)
  );
}

function within(rect, point) {
  return (
    point.x >= rect.x && point.y >= rect.y && point.x < rect.x + rect.w && point.y < rect.y + rect.h
  );
}

export function inCamp(creature, rect) {
  const leg = creature.leg;
  if (!leg) return within(rect, creature.pos);
  return within(rect, leg.from) && within(rect, leg.to);
}

export function showsTag(creature, rect) {
  return creature.helperKey !== null && !inCamp(creature, rect);
}

export function tickingHelpers(helpers, creatures, { tags, rect, cardId }) {
  const keys = new Set();
  for (const creature of creatures.values()) {
    if ((tags && showsTag(creature, rect)) || creature.id === cardId) keys.add(creature.helperKey);
  }
  return helpers.filter((helper) => keys.has(helper.key));
}

function leadOf(agent, named) {
  const harness = harnessAt(named, agent)?.id;
  return {
    key: agent.address,
    name: `${agent.space_name} / ${agent.tab_name}`,
    status: agent.status ?? "idle",
    focusable: true,
    ...(harness && { harness }),
  };
}

export function teamOf(listed, tab, helpers, named) {
  const shown = tab === null ? listed : listed.filter((agent) => agent.tab === tab);
  const keys = new Set(shown.map((agent) => agent.address));
  return {
    leads: shown.map((agent) => leadOf(agent, named)),
    helpers: helpers.filter((helper) => keys.has(helper.lead)),
  };
}

export function animated(herd) {
  for (const creature of herd.creatures.values()) {
    if (creature.mode !== "camp") return true;
  }
  return false;
}

export function attackOf(creature, isAnimated, anims) {
  if (!creature.held || !isAnimated || animFor(ATTACK, anims) !== ATTACK) return null;
  return anims[ATTACK];
}

export function spriteFile(creature, isAnimated, anims, now) {
  if (creature.held && !isAnimated) return `still-${creature.row}.png`;
  if (creature.held) return beatFile({ anim: animFor(ATTACK, anims), row: creature.row }, anims);
  if (creature.mode === "camp") return isAnimated ? "sleep.webp" : "sleep.png";
  if (!isAnimated) return `still-${creature.row}.png`;
  if (creature.beat && BEAT_MODES.has(creature.mode)) return beatFile(creature.beat, anims);
  return `${walking(creature, now) ? "walk" : "idle"}-${creature.row}.webp`;
}

export function labelOf(creature, kinds) {
  if (typeOfKey(creature.kind) === UNKNOWN && creature.info?.type) return creature.info.type;
  return kinds[creature.kind]?.label ?? creature.kind;
}

export function counts(herd) {
  let working = 0;
  let home = 0;
  for (const creature of herd.creatures.values()) {
    if (creature.info?.status === "working") working++;
    if (creature.mode === "returning") home++;
  }
  return { working, home, overflow: herd.overflow };
}

function newCreature(id, kind, extra, pos, now) {
  return {
    id,
    kind,
    extra,
    helperKey: null,
    lead: null,
    info: null,
    mode: "camp",
    pos,
    home: pos,
    row: 0,
    leg: null,
    legs: [],
    beat: null,
    beats: [],
    last: null,
    visit: null,
    since: now,
    sleeping: true,
    opacity: 1,
    goneAt: 0,
    held: null,
    droppedAt: 0,
    petUntil: 0,
    hopUntil: 0,
  };
}

function around(mask, point) {
  const reach = ROAM_TILES * mask.tile;
  const box = bounds(mask);
  const x = Math.max(box.x, point.x - reach);
  const y = Math.max(box.y, point.y - reach);
  return {
    x,
    y,
    w: Math.min(box.x + box.w, point.x + reach) - x,
    h: Math.min(box.y + box.h, point.y + reach) - y,
  };
}

function roamTarget(ctx, origin) {
  return pick(ctx.mask, around(ctx.mask, origin), ctx.rand);
}

function plan(mask, from, stops) {
  const legs = [];
  let at = from;
  for (const stop of stops) {
    const part = route(mask, at, stop);
    if (part === null) return null;
    legs.push(...part);
    at = stop;
  }
  return tidy(mask, from, legs, new Set(stops));
}

function nextLeg(creature, ctx) {
  const to = creature.legs.shift();
  if (to.reset) {
    place(creature, { x: to.x, y: to.y }, "reset");
    creature.leg = null;
    return;
  }
  const from = creature.pos;
  const start = chainStart(creature.leg, ctx.now);
  const speed = creatureSpeed(ctx.kinds[creature.kind]?.walk);
  creature.leg = { from, to, start, end: start + legMs(from, to, speed) };
  creature.row = dirRow(to.x - from.x, to.y - from.y);
  creature.pos = to;
}

function planOn(masks, from, stops) {
  for (const mask of masks) {
    const legs = plan(mask, from, stops);
    if (legs !== null) return legs;
  }
  return null;
}

function straight(creature, ctx, stops) {
  const mask = ctx.masks.at(-1);
  const legs = [];
  let at = creature.pos;
  for (const stop of stops) {
    const { end, whole } = clipRun(mask, at, stop);
    if (end.x !== at.x || end.y !== at.y) legs.push(end);
    if (!whole) {
      legs.push({ x: stop.x, y: stop.y, reset: true });
      break;
    }
    at = stop;
  }
  creature.legs = legs;
  if (creature.legs.length > 0) nextLeg(creature, ctx);
}

function travel(creature, ctx, mode, stops, masks = [ctx.mask]) {
  const legs = planOn(masks, creature.pos, stops);
  creature.mode = mode;
  creature.sleeping = false;
  creature.beat = null;
  creature.beats = [];
  creature.visit = null;
  creature.legs = legs ?? [];
  if (creature.legs.length > 0) nextLeg(creature, ctx);
  return legs !== null;
}

function turn(creature, ctx) {
  const trainer = ctx.herd.trainers.get(creature.lead);
  if (!trainer) return;
  const at = where(creature, ctx.now);
  const from = where(trainer, ctx.now);
  trainer.row = trainerRow(at.x - from.x, at.y - from.y);
  trainer.turnUntil = ctx.now + TURN_MS;
  trainer.glance = { row: trainer.row, until: trainer.turnUntil };
}

function depart(creature, ctx) {
  const via = AT_CAMP.has(creature.mode) ? [ctx.exit] : [];
  const target = roamTarget(ctx, via[0] ?? creature.pos);
  travel(creature, ctx, "leaving", target ? [...via, target] : via);
  turn(creature, ctx);
  return true;
}

function home(creature, ctx) {
  const stops = creature.extra ? [ctx.exit] : [ctx.exit, creature.home];
  if (!travel(creature, ctx, "returning", stops, ctx.masks)) straight(creature, ctx, stops);
  turn(creature, ctx);
  return true;
}

function atHome(creature, ctx) {
  const stop = creature.extra ? ctx.exit : creature.home;
  return creature.pos.x === stop.x && creature.pos.y === stop.y;
}

function arrive(creature, ctx) {
  turn(creature, ctx);
  creature.helperKey = null;
  creature.lead = null;
  if (creature.extra) {
    creature.mode = "fading";
    creature.opacity = 0;
    creature.goneAt = ctx.now + FADE_MS;
    return true;
  }
  creature.mode = "camp";
  creature.row = 0;
  creature.since = ctx.now;
  creature.sleeping = true;
  creature.info = null;
  return true;
}

function begin(creature, beat, now) {
  creature.row = beat.row;
  if (beat.pulse) creature.hopUntil = now + HOP_MS;
  creature.beat = { anim: beat.anim, row: beat.row, until: now + beat.ms };
}

function perform(creature, ctx, name, target) {
  const anims = ctx.kinds[creature.kind]?.anims;
  const [first, ...rest] = planBeats(name, { row: creature.row, anims, rand: ctx.rand, target });
  creature.mode = "roam-idle";
  creature.beats = rest;
  begin(creature, first, ctx.now);
  return true;
}

function neighborOf(creature, ctx) {
  const here = where(creature, ctx.now);
  const reach = VISIT_TILES * ctx.maps.tile;
  let nearest = null;
  let best = reach;
  for (const other of ctx.herd.creatures.values()) {
    if (other === creature || other.held || !OUT.has(other.mode)) continue;
    const at = where(other, ctx.now);
    const distance = Math.hypot(at.x - here.x, at.y - here.y);
    if (distance >= best) continue;
    best = distance;
    nearest = other;
  }
  return nearest;
}

function standNear(ctx, point) {
  const { tile } = ctx.maps;
  const reach = STAND_TILES * tile;
  const area = { x: point.x - reach, y: point.y - reach, w: reach * 2, h: reach * 2 };
  for (let attempt = 0; attempt < STAND_TRIES; attempt++) {
    const spot = pick(ctx.mask, area, ctx.rand);
    if (spot && Math.hypot(spot.x - point.x, spot.y - point.y) >= tile) return spot;
  }
  return null;
}

function approach(creature, ctx, other) {
  const stand = standNear(ctx, where(other, ctx.now));
  if (!stand) return perform(creature, ctx, "look", creature.row);
  travel(creature, ctx, "roam-walk", [stand]);
  creature.visit = other.id;
  return true;
}

function meet(creature, ctx) {
  const other = ctx.herd.creatures.get(creature.visit);
  creature.visit = null;
  const here = where(creature, ctx.now);
  const there = other ? where(other, ctx.now) : here;
  creature.last = "visit";
  return perform(creature, ctx, "visit", dirRow(there.x - here.x, there.y - here.y));
}

function think(creature, ctx) {
  const other = neighborOf(creature, ctx);
  const name = choose({ last: creature.last, neighbor: other !== null, rand: ctx.rand });
  creature.last = name;
  if (name === "walk") return roam(creature, ctx);
  if (name === "visit") return approach(creature, ctx, other);
  return perform(creature, ctx, name, creature.row);
}

function rest(creature, ctx) {
  creature.mode = "roam-idle";
  if (creature.visit !== null) return meet(creature, ctx);
  creature.last = "walk";
  return think(creature, ctx);
}

function nextBeat(creature, ctx) {
  if (creature.beat && ctx.now < creature.beat.until) return false;
  const next = creature.beats.shift();
  if (!next) return think(creature, ctx);
  begin(creature, next, ctx.now);
  return true;
}

function wake(creature, ctx) {
  const [first] = planBeats("wake", {
    row: 0,
    anims: ctx.kinds[creature.kind]?.anims,
    rand: ctx.rand,
  });
  creature.mode = "waking";
  creature.sleeping = false;
  begin(creature, first, ctx.now);
  return true;
}

function rise(creature, ctx, out) {
  if (ctx.now < creature.beat.until) return false;
  creature.beat = null;
  if (out) return depart(creature, ctx);
  creature.mode = "camp";
  creature.sleeping = true;
  return true;
}

function roam(creature, ctx) {
  const target = roamTarget(ctx, creature.pos);
  travel(creature, ctx, "roam-walk", target ? [target] : []);
  return true;
}

function strayed(creature, ctx) {
  return OUT.has(creature.mode) && creature.legs.length === 0 && !walkable(ctx.mask, creature.pos);
}

function retreat(creature, ctx) {
  const back = nearestWalkable(ctx.mask, creature.pos);
  if (back === null) return false;
  if (!travel(creature, ctx, "roam-walk", [back], ctx.masks)) straight(creature, ctx, [back]);
  return true;
}

function settle(creature, ctx) {
  const { now } = ctx;
  if (creature.mode === "fading") return false;
  if (creature.mode === "emerging") {
    if (now - creature.since < APPEAR_MS) return false;
    creature.opacity = 1;
    return depart(creature, ctx);
  }
  const out = creature.helperKey !== null && ctx.working.has(creature.helperKey);
  if (creature.mode === "waking") return rise(creature, ctx, out);
  if (out && creature.mode === "camp") return wake(creature, ctx);
  if (out && creature.mode === "returning") return depart(creature, ctx);
  if (!out && OUT.has(creature.mode)) return home(creature, ctx);
  if (strayed(creature, ctx)) return retreat(creature, ctx);
  if (creature.legs.length > 0) {
    nextLeg(creature, ctx);
    return true;
  }
  if (creature.mode === "camp") return false;
  if (creature.mode === "roam-idle") return nextBeat(creature, ctx);
  if (creature.mode === "returning")
    return atHome(creature, ctx) ? arrive(creature, ctx) : home(creature, ctx);
  return rest(creature, ctx);
}

export function seating(kinds, slots, rooms) {
  const names = Object.keys(kinds).filter((key) => !isGuestKey(key));
  const seats = new Map();
  if (!rooms) {
    names.forEach((name, index) => seats.set(name, slots[Math.min(index, slots.length - 1)]));
    return seats;
  }
  const need = (name) => Math.min((kinds[name].width ?? 0) / SEAT_WIDTH, MAX_NEED);
  const free = slots.map((slot, index) => ({ slot, room: rooms[index] ?? 1 }));
  const take = (name) => {
    if (free.length === 0) {
      seats.set(name, slots[slots.length - 1]);
      return;
    }
    let at = free.findIndex((entry) => entry.room >= need(name));
    if (at < 0)
      at = free.reduce((best, entry, index) => (entry.room > free[best].room ? index : best), 0);
    seats.set(name, free.splice(at, 1)[0].slot);
  };
  const wide = names
    .filter((name) => need(name) > 1)
    .sort((a, b) => need(b) - need(a) || names.indexOf(a) - names.indexOf(b));
  wide.forEach(take);
  names.filter((name) => !wide.includes(name)).forEach(take);
  return seats;
}

function syncResidents(herd, kinds, slots, rooms, now) {
  let changed = false;
  let seats = null;
  Object.keys(kinds).forEach((kind) => {
    if (isGuestKey(kind)) return;
    const id = `kind:${kind}`;
    if (herd.creatures.has(id)) return;
    if (seats === null) seats = seating(kinds, slots, rooms);
    herd.creatures.set(id, newCreature(id, kind, false, seats.get(kind), now));
    changed = true;
  });
  return changed;
}

function roaming(ctx) {
  return ctx.stroll && (ctx.maps.camp?.pois?.length ?? 0) > 0;
}

function adopt(trainer, lead) {
  if (trainer.harness === lead.harness) return false;
  trainer.harness = lead.harness;
  return true;
}

function syncTrainers(herd, leads, ctx) {
  let changed = false;
  const keep = new Set(leads.map((lead) => lead.key));
  for (const key of [...herd.trainers.keys()]) {
    if (keep.has(key)) continue;
    herd.trainers.delete(key);
    changed = true;
  }
  const spots = trainerSpots(ctx.maps);
  leads.forEach((lead, index) => {
    const spot = spots[Math.min(index, spots.length - 1)] ?? ctx.exit;
    const pos = { x: spot.x + Math.max(0, index - (spots.length - 1)) * SPILL_X, y: spot.y };
    const trainer = herd.trainers.get(lead.key);
    if (!trainer) {
      herd.trainers.set(lead.key, {
        key: lead.key,
        pos,
        home: pos,
        row: 0,
        turnUntil: 0,
        name: lead.name,
        status: lead.status,
        focusable: lead.focusable,
        harness: lead.harness,
        ...newStroll(ctx.now, ctx.rand),
      });
      changed = true;
      return;
    }
    if (adopt(trainer, lead)) changed = true;
    if (trainer.turnUntil > 0 && ctx.now >= trainer.turnUntil) {
      trainer.turnUntil = 0;
      if (!trainer.pending) trainer.row = trainer.face;
      changed = true;
    }
    if (
      trainer.home.x !== pos.x ||
      trainer.home.y !== pos.y ||
      trainer.name !== lead.name ||
      trainer.status !== lead.status
    ) {
      Object.assign(trainer, { home: pos, name: lead.name, status: lead.status });
      if (!roaming(ctx)) place(trainer, pos, "reset");
      changed = true;
    }
  });
  return changed;
}

function claim(herd, ctx, helper, kinds) {
  const kind = keyOfHelper(kinds, helper.harness, helper.type);
  const resident = herd.creatures.get(`kind:${kind}`);
  const free = resident && !(resident.helperKey !== null && ctx.working.has(resident.helperKey));
  let creature = resident;
  if (!free) {
    creature = newCreature(`extra:${helper.key}`, kind, true, ctx.exit, ctx.now);
    creature.mode = "emerging";
    creature.opacity = 0;
    herd.creatures.set(creature.id, creature);
  }
  creature.helperKey = helper.key;
  creature.lead = helper.lead;
  return creature;
}

function refresh(creature, ctx, helper) {
  const previous = creature.info;
  const status = ctx.working.has(creature.helperKey) ? "working" : "done";
  const type = helper?.type ?? previous?.type ?? null;
  const text = helper?.text ?? previous?.text ?? "";
  const time = helper?.time ?? previous?.time ?? "";
  const terminal = helper?.terminal ?? previous?.terminal ?? null;
  const unchanged =
    Boolean(previous) &&
    previous.type === type &&
    previous.text === text &&
    previous.status === status &&
    previous.time === time &&
    previous.lead === creature.lead &&
    previous.terminal === terminal;
  if (unchanged) return false;
  creature.info = { type, text, status, time, lead: creature.lead, terminal };
  return previous?.text !== text || previous?.status !== status;
}

export function carriable(herd, id) {
  const creature = herd.creatures.get(id);
  return Boolean(creature) && !creature.held && !CARRY_BLOCKED.has(creature.mode);
}

export function lift(herd, id, now) {
  if (!carriable(herd, id)) return null;
  const creature = herd.creatures.get(id);
  const origin = where(creature, now);
  creature.held = { origin };
  place(creature, origin, "lift");
  creature.leg = null;
  creature.legs = [];
  creature.beat = null;
  creature.beats = [];
  creature.visit = null;
  creature.since = now;
  return origin;
}

export function carry(herd, id, point) {
  const creature = herd.creatures.get(id);
  if (!creature?.held) return false;
  place(creature, point, "carry");
  return true;
}

export function drop(herd, id, target, now) {
  const creature = herd.creatures.get(id);
  if (!creature?.held) return false;
  place(creature, target ?? creature.held.origin, "drop");
  creature.held = null;
  creature.droppedAt = now;
  creature.since = now;
  if (OUT.has(creature.mode)) {
    creature.mode = "roam-idle";
    creature.beat = { anim: "idle", row: creature.row, until: now + DROP_PAUSE_MS };
  }
  return true;
}

export function petting(herd, now) {
  for (const creature of herd.creatures.values()) {
    if (now < creature.petUntil) return true;
  }
  return false;
}

export function pet(herd, id, now) {
  const creature = herd.creatures.get(id);
  if (!creature || creature.held) return false;
  creature.petUntil = now + PET_MS;
  creature.hopUntil = now + HOP_MS;
  return true;
}

export function step(herd, now, inputs, rand) {
  const { helpers, leads, kinds, maps, mask, maxOut } = inputs;
  const live = helpers.filter((helper) => helper.status === "working");
  const active = live.slice(Math.max(0, live.length - maxOut));
  const ctx = {
    herd,
    now,
    mask,
    maps,
    kinds,
    rand,
    masks: inputs.fullMask ? [mask, inputs.fullMask] : [mask],
    trainerSpeed: trainerSpeed(inputs.trainerWalk),
    exit: campExit(maps),
    says: inputs.says ?? NO_SAYS,
    stroll: inputs.stroll === true,
    makeWay,
    shelter: inputs.shelter ?? null,
    working: new Set(active.map((helper) => helper.key)),
  };
  let changed = herd.overflow !== live.length - active.length;
  herd.overflow = live.length - active.length;
  if (syncResidents(herd, kinds, campSlots(maps), campRooms(maps), now)) changed = true;
  if (syncTrainers(herd, leads, ctx)) changed = true;

  const holders = new Map();
  for (const creature of herd.creatures.values()) {
    if (creature.helperKey !== null && creature.mode !== "fading")
      holders.set(creature.helperKey, creature);
  }
  for (const helper of active) {
    if (holders.has(helper.key)) continue;
    holders.set(helper.key, claim(herd, ctx, helper, kinds));
    changed = true;
  }
  const byKey = new Map(helpers.map((helper) => [helper.key, helper]));
  for (const creature of herd.creatures.values()) {
    if (creature.helperKey === null) continue;
    if (refresh(creature, ctx, byKey.get(creature.helperKey))) changed = true;
  }

  for (const creature of [...herd.creatures.values()]) {
    if (creature.mode === "fading" && now >= creature.goneAt) {
      herd.creatures.delete(creature.id);
      changed = true;
      continue;
    }
    if (creature.held || creature.halted || walking(creature, now)) continue;
    const drawn = shapeOf(creature);
    if (settle(creature, ctx) && shapeOf(creature) !== drawn) changed = true;
  }
  if (strollTrainers(herd, ctx)) changed = true;
  if (followTrainers(herd, ctx)) changed = true;
  return changed;
}

export { footY, walking, where };
