import { writeFileSync } from "node:fs";
import { PLACEMENTS_VERSION } from "../../features/field/utils/camps.js";
import { computePlacement, createWorld } from "../../features/field/controllers/world.js";
import { seating } from "../../features/field/controllers/herd.js";
import { PLACEMENTS_PATH, load } from "./strollplan.mjs";

const { sheet, maps, kits, kinds } = load();
const bare = load({ placements: false });

export function placed(index, kit) {
  const world = createWorld("check", index, maps, kit);
  return {
    file: sheet.maps[index].file,
    kit: kit.id,
    camp: world.layout.camp,
    shelter: world.shelter,
    mask: world.mask,
  };
}

function problems() {
  const found = [];
  sheet.maps.forEach((entry, index) => {
    for (const kit of kits.kits) {
      const { camp } = placed(index, kit);
      if (camp.short > 0)
        found.push(`${entry.file} + ${kit.id}: ${camp.short} Pokémon have no outside spot`);
    }
  });
  return found;
}

function table() {
  const pairs = {};
  bare.sheet.maps.forEach((entry, index) => {
    for (const kit of bare.kits.kits)
      pairs[`${entry.file}:${kit.id}`] = computePlacement(bare.maps, index, kit);
  });
  return { version: PLACEMENTS_VERSION, pairs };
}

function elsewhere() {
  const here = new Set(bare.sheet.maps.map((entry) => entry.file));
  const offered = new Set(
    bare.kits.kits.flatMap((kit) => Object.values(kit.shelters).flat()).map((item) => item.id)
  );
  const rows = Object.entries(maps.placements ?? {});
  return Object.fromEntries(
    rows.filter(
      ([key, row]) => !here.has(key.split(":")[0]) && (!row.shelter || offered.has(row.shelter.id))
    )
  );
}

function stale() {
  const found = [];
  const fresh = table().pairs;
  for (const [key, entry] of Object.entries(fresh)) {
    if (JSON.stringify(maps.placements?.[key]) !== JSON.stringify(entry))
      found.push(`${key}: placements.json is stale, run placement.mjs build`);
  }
  return found;
}

function report() {
  const rows = [];
  sheet.maps.forEach((entry, index) => {
    for (const kit of kits.kits) {
      const { shelter } = placed(index, kit);
      const chain = kit.shelters[kits.grounds[entry.file]] ?? kit.shelters.grass;
      const wanted = chain[0].id;
      rows.push({
        file: entry.file,
        ground: kits.grounds[entry.file],
        kit: kit.id,
        wanted,
        got: shelter?.id ?? null,
        side: shelter?.side ?? null,
        doored: shelter?.doored ?? false,
      });
    }
  });
  return rows;
}

const [mode, file, id] = process.argv.slice(2);
if (mode === "report") console.log(JSON.stringify(report()));
if (mode === "build") {
  const fresh = table();
  const built = { ...fresh, pairs: { ...fresh.pairs, ...elsewhere() } };
  writeFileSync(new URL(`../../${PLACEMENTS_PATH}`, import.meta.url), `${JSON.stringify(built)}\n`);
  console.log(`${Object.keys(built.pairs).length} placements written`);
}
if (mode === "check") {
  const found = [...problems(), ...stale()];
  found.forEach((line) => console.error(line));
  process.exit(found.length > 0 ? 1 : 0);
}
if (mode === "show") {
  const index = sheet.maps.findIndex((entry) => entry.file === file);
  const { camp, shelter } = placed(
    index,
    kits.kits.find((kit) => kit.id === id)
  );
  const seats = [...seating(kinds, camp.spots, camp.rooms)];
  console.log(
    JSON.stringify({
      seats,
      spots: camp.spots,
      rooms: camp.rooms,
      trainers: camp.trainerSpots,
      pois: camp.pois,
      exit: camp.exitSpot,
      inside: camp.inside,
      shelter,
      rect: camp.rect,
      short: camp.short,
    })
  );
}
