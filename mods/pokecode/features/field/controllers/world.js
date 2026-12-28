import { createCamera } from "../utils/camera.js";
import { createMask, layoutOf } from "../field.js";
import { applyKit, blockKit, seatCamp, seatsOf, shelterChain } from "../utils/camps.js";
import { chosenIn, chosenIndex } from "../utils/map-choice.js";
import { blockShelter, shelterSpots } from "../utils/shelter.js";
import { hashOf } from "../../../shared/utils/hash.js";
import { createHerd, step } from "./herd.js";

const SHELTER_TRIES = 30;
const STALE_TRIES = 6;
const QUICK_TRIES = 1;

export const TIMED_FIELDS = Object.freeze({
  herd: Object.freeze(["quietUntil"]),
  creature: Object.freeze([
    "since",
    "goneAt",
    "droppedAt",
    "petUntil",
    "hopUntil",
    "leg.start",
    "leg.end",
    "beat.until",
  ]),
  trainer: Object.freeze(["turnUntil", "nextAt", "glance.until", "leg.start", "leg.end"]),
  follower: Object.freeze(["leg.start", "leg.end", "holdUntil", "crossAt"]),
});

export function pickMap(tab, taken, count) {
  const use = new Array(count).fill(0);
  for (const map of taken) use[map]++;
  const start = hashOf(tab) % count;
  let best = start;
  for (let offset = 1; offset < count; offset++) {
    const at = (start + offset) % count;
    if (use[at] < use[best]) best = at;
  }
  return best;
}

export function randomMap(taken, current, count, rand) {
  const use = new Array(count).fill(0);
  for (const map of taken) use[map]++;
  const others = use
    .map((used, index) => ({ used, index }))
    .filter((item) => item.index !== current);
  if (others.length === 0) return 0;
  const least = Math.min(...others.map((item) => item.used));
  const ties = others.filter((item) => item.used === least);
  return ties[Math.floor(rand() * ties.length)].index;
}

export function scopedId(tab, role, key) {
  return `${role}-${tab}-${key}`;
}

export function emptyWorld() {
  return {
    tab: null,
    map: null,
    layout: null,
    mask: null,
    shelter: null,
    camp: null,
    herd: createHerd(),
    camera: createCamera(),
    bubbles: new Map(),
    pulse: "",
    cardId: null,
    placed: false,
    homed: true,
    resized: false,
    frozenAt: null,
    paused: 0,
  };
}

function seatedWith(site, shelter, { seats = null, loose = false } = {}) {
  const { placed, mask, camp, seed } = site;
  const trial = { ...mask, cells: mask.cells.slice() };
  if (shelter) blockShelter(trial, shelter);
  return {
    layout: seatCamp(placed, trial, shelter, camp, seed, seats, loose),
    mask: trial,
    camp,
    shelter,
    loose,
  };
}

const PITCHED = new WeakMap();

function bestShelter(site, loose) {
  const { placed, mask, map, camp, maps, limits } = site;
  const spots = shelterSpots(
    placed,
    mask,
    map,
    shelterChain(camp, maps.grounds, maps.maps[map].file)
  );
  let best = null;
  let stale = 0;
  for (let tries = 0; tries < limits.tries && stale < limits.stale; tries++) {
    const next = spots.next();
    if (next.done) break;
    const seated = seatedWith(site, next.value, { loose });
    if (best === null || seated.layout.camp.short < best.layout.camp.short) {
      best = seated;
      stale = 0;
    } else {
      stale++;
    }
    if (best.layout.camp.short === 0) break;
  }
  return best;
}

const FULL = { tries: SHELTER_TRIES, stale: STALE_TRIES };
const QUICK = { tries: QUICK_TRIES, stale: QUICK_TRIES };
const SIGNED = new WeakMap();

export function placementKey(maps, map, camp) {
  return `${maps.maps[map].file}:${camp.id}`;
}

export function placementSig(maps, map, camp) {
  let byKit = SIGNED.get(maps);
  if (!byKit) {
    byKit = new Map();
    SIGNED.set(maps, byKit);
  }
  const key = placementKey(maps, map, camp);
  if (!byKit.has(key))
    byKit.set(
      key,
      hashOf(JSON.stringify([camp, maps.maps[map], maps.grounds?.[maps.maps[map].file] ?? null]))
    );
  return byKit.get(key);
}

function chosen(site, loose) {
  const best = bestShelter(site, loose);
  if (best !== null && (best.layout.camp.short === 0 || site.limits === QUICK)) return best;
  const bare = seatedWith(site, null, { loose });
  if (best === null || bare.layout.camp.short <= best.layout.camp.short) return bare;
  return best;
}

function searched(site) {
  const strict = chosen(site, false);
  if (strict.layout.camp.short === 0) return strict;
  const loose = chosen(site, true);
  if (loose.layout.camp.short < strict.layout.camp.short) return loose;
  return strict;
}

function stored(maps, map, camp) {
  const entry = maps.placements?.[placementKey(maps, map, camp)];
  if (!entry || entry.sig !== placementSig(maps, map, camp)) return null;
  return entry;
}

function pitched(placed, mask, map, camp, maps) {
  const key = placementKey(maps, map, camp);
  const site = { placed, mask, map, camp, maps, seed: hashOf(key), limits: QUICK };
  const entry = stored(maps, map, camp);
  if (entry) return seatedWith(site, entry.shelter, { seats: seatsOf(entry.seats) });
  const known = PITCHED.get(maps)?.get(key);
  if (known) return seatedWith(site, known.shelter, { loose: known.loose });
  const found = searched(site);
  if (!PITCHED.has(maps)) PITCHED.set(maps, new Map());
  PITCHED.get(maps).set(key, { shelter: found.shelter, loose: found.loose });
  return found;
}

function partsOf(maps, map, camp) {
  const base = layoutOf(maps, map);
  const mask = createMask(maps, map);
  if (!camp) return { base, mask, placed: null };
  const placed = applyKit(base, camp);
  blockKit(mask, placed, camp);
  return { base, mask, placed };
}

function groundOf(maps, map, camp) {
  const { base, mask, placed } = partsOf(maps, map, camp);
  if (!camp) return { layout: base, mask, camp, shelter: null };
  return pitched(placed, mask, map, camp, maps);
}

export function computePlacement(maps, map, camp) {
  const { mask, placed } = partsOf(maps, map, camp);
  const seed = hashOf(placementKey(maps, map, camp));
  const found = searched({ placed, mask, map, camp, maps, seed, limits: FULL });
  const seated = found.layout.camp;
  return {
    sig: placementSig(maps, map, camp),
    shelter: found.shelter,
    seats: {
      spots: seated.spots.slice(seated.inside).map(({ x, y }) => [x, y]),
      rooms: seated.rooms.slice(seated.inside),
      short: seated.short,
    },
  };
}

export function createWorld(tab, map, maps, camp = null) {
  return { ...emptyWorld(), tab, map, ...groundOf(maps, map, camp) };
}

export function retarget(world, map, maps, camp = world.camp) {
  world.map = map;
  Object.assign(world, groundOf(maps, map, camp));
  world.herd = createHerd();
  world.camera = createCamera(world.camera.zoom);
  world.cardId = null;
  world.placed = false;
  world.homed = true;
  world.resized = true;
}

export function createBook() {
  return { worlds: new Map(), active: null };
}

export function freeze(world, now) {
  world.frozenAt = now;
  world.bubbles.clear();
  world.pulse = "";
}

function shiftField(node, path, gap) {
  const keys = path.split(".");
  const field = keys.pop();
  const owner = keys.reduce((parent, key) => parent?.[key], node);
  if (typeof owner?.[field] === "number" && owner[field] > 0) owner[field] += gap;
}

function shiftTimes(node, kind, gap) {
  for (const path of TIMED_FIELDS[kind]) shiftField(node, path, gap);
}

function park(world, now, ctx) {
  const camp = createHerd();
  step(
    camp,
    now,
    {
      helpers: [],
      leads: [],
      kinds: ctx.kinds,
      maps: world.layout,
      mask: world.mask,
      maxOut: ctx.maxOut,
    },
    ctx.rand
  );
  for (const [id, creature] of [...world.herd.creatures]) {
    if (creature.helperKey === null || ctx.working.has(creature.helperKey)) continue;
    const home = camp.creatures.get(id);
    if (home) Object.assign(creature, home);
    else world.herd.creatures.delete(id);
  }
}

export function shiftHerd(herd, gap) {
  shiftTimes(herd, "herd", gap);
  for (const creature of herd.creatures.values()) shiftTimes(creature, "creature", gap);
  for (const trainer of herd.trainers.values()) shiftTimes(trainer, "trainer", gap);
  for (const follower of herd.followers.values()) shiftTimes(follower, "follower", gap);
}

export function resume(world, now, ctx) {
  const gap = now - world.frozenAt;
  world.paused += gap;
  shiftHerd(world.herd, gap);
  park(world, now, ctx);
  world.frozenAt = null;
  world.resized = true;
}

function assign(book, tab, ctx) {
  const chosen = chosenIndex(ctx.choices, tab, ctx.maps);
  if (chosen !== null) return chosen;
  if (ctx.pinned !== null) return ctx.pinned;
  return pickMap(
    tab,
    [...book.worlds.values()].map((other) => other.map),
    ctx.maps.maps.length
  );
}

function assignCamp(book, tab, ctx) {
  const kits = ctx.kits ?? [];
  if (kits.length === 0) return null;
  const ids = kits.map((kit) => kit.id);
  const chosen = chosenIn(ctx.campChoices, tab, ids);
  if (chosen !== null) return kits[chosen];
  const taken = [...book.worlds.values()]
    .map((other) => ids.indexOf(other.camp?.id))
    .filter((index) => index !== -1);
  return kits[pickMap(tab, taken, kits.length)];
}

export function mapFor(book, tab, ctx) {
  const known = book.worlds.get(tab);
  if (known) return known.map;
  return assign(book, tab, ctx);
}

export function select(book, tab, now, ctx) {
  const previous = book.worlds.get(book.active);
  if (previous && book.active !== tab) freeze(previous, now);
  let world = book.worlds.get(tab);
  if (!world) {
    world = createWorld(tab, assign(book, tab, ctx), ctx.maps, assignCamp(book, tab, ctx));
    book.worlds.set(tab, world);
  }
  if (world.frozenAt !== null) resume(world, now, ctx);
  book.active = tab;
  return world;
}

export function prune(book, live) {
  if (live.size === 0) return;
  for (const tab of [...book.worlds.keys()]) {
    if (tab !== book.active && !live.has(tab)) book.worlds.delete(tab);
  }
}
