import { mapThumb } from "./map-menu.js";
import { seatOutside } from "./outside.js";
import { doorOf } from "./shelter.js";

const KITS_VERSION = 3;
const DEFAULT_GROUND = "grass";
const DEFAULT_SIZE = [12, 8];

export function emptyKits() {
  return { kits: [], classes: [], size: DEFAULT_SIZE, grounds: {} };
}

function validKit(kit) {
  const fields = [kit?.id, kit?.name, kit?.ground, kit?.thumb];
  const lists = [
    kit?.bodies,
    kit?.caps,
    kit?.blocked,
    kit?.spots,
    kit?.trainers,
    kit?.exit,
    kit?.rooms,
    kit?.pois,
    kit?.floor,
    kit?.walk,
  ];
  const chains = Object.values(kit?.shelters ?? {});
  return (
    fields.every((value) => typeof value === "string") &&
    lists.every(Array.isArray) &&
    chains.length > 0 &&
    chains.every(Array.isArray)
  );
}

export function readKits(text) {
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return emptyKits();
  }
  if (parsed?.version !== KITS_VERSION || !Array.isArray(parsed.kits)) return emptyKits();
  return {
    kits: parsed.kits.filter(validKit),
    classes: Array.isArray(parsed.classes) ? parsed.classes : [],
    size: Array.isArray(parsed.size) ? parsed.size : DEFAULT_SIZE,
    grounds: {},
  };
}

export function withGrounds(kits, text) {
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return kits;
  }
  const maps = parsed?.maps;
  if (!maps || typeof maps !== "object") return kits;
  return {
    ...kits,
    grounds: Object.fromEntries(
      Object.entries(maps).filter(([, name]) => typeof name === "string")
    ),
  };
}

export const PLACEMENTS_VERSION = 1;

export function readPlacements(text) {
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    parsed?.version !== PLACEMENTS_VERSION ||
    typeof parsed.pairs !== "object" ||
    parsed.pairs === null
  )
    return null;
  return parsed.pairs;
}

export function seatsOf(stored) {
  return {
    spots: stored.spots.map(([x, y]) => ({ x, y })),
    rooms: stored.rooms,
    short: stored.short,
  };
}

export function kitIds(kits) {
  return kits.kits.map((kit) => kit.id);
}

export function groundClass(kits, file) {
  const name = kits.grounds[file];
  return kits.classes.includes(name) ? name : DEFAULT_GROUND;
}

export function groundFile(kit, name) {
  return kit.ground.replace("{class}", name);
}

export function campRows(kits) {
  return kits.kits.map((kit) => ({
    key: kit.id,
    name: kit.name,
    note: kit.note ?? "",
    thumb: mapThumb(
      { thumb: kit.thumb },
      { cols: kit.thumbSize?.[0] ?? kits.size[0], rows: kit.thumbSize?.[1] ?? kits.size[1] }
    ),
  }));
}

export function campOrigin(layout) {
  const [col, row] = layout.camp.rect;
  return { x: col * layout.tile, y: row * layout.tile };
}

export function applyKit(layout, kit) {
  const origin = campOrigin(layout);
  const place = ([x, y]) => ({ x: origin.x + x, y: origin.y + y });
  const pois = kit.pois.map((poi) => ({ ...poi, ...place([poi.x, poi.y]) }));
  const feet = [...kit.bodies, ...kit.caps, ...(kit.fx ?? [])].map((piece) => ({
    x0: origin.x + piece.x,
    x1: origin.x + piece.x + piece.w,
    y: origin.y + piece.base,
  }));
  return {
    ...layout,
    camp: {
      ...layout.camp,
      kit: kit.id,
      spots: kit.spots.map(place),
      trainerSpots: kit.trainers.map(place),
      exitSpot: place(kit.exit),
      rooms: kit.rooms,
      pois,
      walk: kit.walk,
      feet,
    },
  };
}

export function shelterChain(kit, grounds, file) {
  return kit.shelters[grounds?.[file]] ?? kit.shelters[DEFAULT_GROUND];
}

export function seatCamp(layout, mask, shelter, kit, seed, seats = null, loose = false) {
  const placed = seats ?? seatOutside({ layout, mask, kit, shelter, seed, loose });
  const pois = shelter?.doored
    ? [...layout.camp.pois, doorOf(shelter, layout.tile)]
    : layout.camp.pois;
  const camp = {
    ...layout.camp,
    spots: [...layout.camp.spots, ...placed.spots],
    rooms: [...layout.camp.rooms, ...placed.rooms],
    pois,
    inside: layout.camp.spots.length,
    short: placed.short,
  };
  return { ...layout, camp };
}

export function blockKit(mask, layout, kit) {
  const [col, row] = layout.camp.rect;
  kit.blocked.forEach((line, j) => {
    for (let i = 0; i < line.length; i++) {
      if (line[i] !== "1") continue;
      const at = (row + j) * mask.cols + col + i;
      if (col + i < mask.cols && row + j < mask.rows) mask.cells[at] = 0;
    }
  });
}

export function campSample(kits) {
  const kit = kits.kits[0];
  return kit?.bodies[0]?.file ?? kit?.caps[0]?.file ?? null;
}
