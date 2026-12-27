import { existsSync, readFileSync } from "node:fs";
import { createWorld } from "../../features/field/controllers/world.js";
import { readKits, readPlacements, withGrounds } from "../../features/field/utils/camps.js";
import { step, where } from "../../features/field/controllers/herd.js";
import { MAX_ROUTE, gridOf, lengthOf, routeOf } from "../../features/field/utils/stroll.js";

const MOD = new URL("../../", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, MOD), "utf8"));
const TICK = 100;
export const START = 1_000_000;

export const PLACEMENTS_PATH = "assets/field/camps/placements.json";

export function load({ placements = true } = {}) {
  const sheet = read("assets/field/maps.json");
  const manifest = read("assets/sprites/manifest.json");
  const config = read("config.json");
  const kits = withGrounds(
    readKits(readFileSync(new URL("assets/field/camps/kits.json", MOD), "utf8")),
    readFileSync(new URL("assets/field/.camp-grounds.json", MOD), "utf8")
  );
  const kinds = {};
  const roster = config.teams.claude;
  for (const [name, entry] of [["unknown", roster.unknown], ...Object.entries(roster.kinds)]) {
    const species = Object.values(manifest.species).find((item) => item.key === entry.species);
    kinds[name] = { label: name, id: null, anims: {}, width: species?.size[0] ?? 48 };
  }
  const stored =
    placements && existsSync(new URL(PLACEMENTS_PATH, MOD))
      ? readPlacements(readFileSync(new URL(PLACEMENTS_PATH, MOD), "utf8"))
      : null;
  return {
    sheet,
    maps: { ...sheet, grounds: kits.grounds, placements: stored ?? undefined },
    kits,
    kinds,
  };
}

export function lcg(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function leadsOf(keys) {
  return keys.map((key) => ({ key, name: key, status: "idle", focusable: true }));
}

export function inputsOf(data, world, { leads = ["t1"], says = new Map(), stroll = true } = {}) {
  return {
    helpers: [],
    leads: leadsOf(leads),
    kinds: data.kinds,
    maps: world.layout,
    mask: world.mask,
    speed: 1.5,
    maxOut: 24,
    stroll,
    shelter: world.shelter,
    says,
  };
}

function reached(data, index, kit) {
  const world = createWorld("check", index, data.maps, kit);
  step(world.herd, START, inputsOf(data, world), lcg(7));
  const grid = gridOf({
    maps: world.layout,
    mask: world.mask,
    herd: world.herd,
    kinds: data.kinds,
    shelter: world.shelter,
  });
  const within = (from, stop) => {
    const legs = routeOf(grid, from, stop);
    return legs !== null && legs.length > 0 && lengthOf(from, legs) <= MAX_ROUTE;
  };
  return { world, within };
}

export function stopsReached(data, { index, kit }) {
  const { world, within } = reached(data, index, kit);
  return world.layout.camp.trainerSpots.map(
    (home) => world.layout.camp.pois.filter((stop) => within(home, stop)).length
  );
}

export function doorReached(data, { index, kit }) {
  const { world, within } = reached(data, index, kit);
  const door = world.layout.camp.pois.find((stop) => stop.name === "door");
  if (!door) return null;
  return world.layout.camp.pois.filter((stop) => stop !== door).some((stop) => within(stop, door));
}

/**
 * @param {any} data
 * @param {{ on?: (...args: any[]) => any, [key: string]: any }} options
 */
export function simulate(
  data,
  { index, kit, seconds, seed = 7, says = new Map(), leads = ["t1"], on = () => {} }
) {
  const world = createWorld("check", index, data.maps, kit);
  const rand = lcg(seed);
  const frames = [];
  for (let spent = 0; spent <= seconds * 1000; spent += TICK) {
    const now = START + spent;
    const changed = step(world.herd, now, inputsOf(data, world, { leads, says }), rand);
    on(now, world, changed);
    frames.push({
      t: spent,
      changed,
      trainers: [...world.herd.trainers.values()].map((trainer) => ({
        key: trainer.key,
        ...where({ pos: trainer.pos, leg: trainer.leg }, now),
        row: trainer.row,
        walking: trainer.leg !== null && now < trainer.leg.end,
      })),
    });
  }
  return { world, frames };
}

if (process.argv[2] === "run") {
  const [, , , file, id, seconds] = process.argv;
  const data = load();
  const index = data.sheet.maps.findIndex((entry) => entry.file === file);
  const { world, frames } = simulate(data, {
    index,
    kit: data.kits.kits.find((kit) => kit.id === id),
    seconds: Number(seconds),
  });
  console.log(
    JSON.stringify({
      frames,
      pois: world.layout.camp.pois,
      spots: world.layout.camp.spots,
      rect: world.layout.camp.rect,
      shelter: world.shelter,
    })
  );
}
