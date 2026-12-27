import { kindLabel } from "./agent-types.js";

export const PLACEHOLDER_NAME = "Placeholder";
const UNKNOWN = "unknown";

export function normalizeName(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function dexOf(id) {
  return id.split("-")[0];
}

function findId(species, name, form, shiny) {
  const wanted = normalizeName(name);
  const wantedForm = form ? normalizeName(form) : null;
  for (const [id, item] of Object.entries(species)) {
    if (Boolean(item.shiny) !== shiny) continue;
    if ((item.form ? normalizeName(item.form) : null) !== wantedForm) continue;
    if (normalizeName(item.key) === wanted || dexOf(id) === String(name)) return id;
  }
  return null;
}

function findEntry(species, entry) {
  const shiny = entry.shiny === true;
  const exact = findId(species, entry.species, entry.form ?? null, shiny);
  if (exact !== null || (!entry.form && !shiny)) return exact;
  return findId(species, entry.species, null, false);
}

function draw(pool, count, rand) {
  const deck = [...pool];
  const take = Math.min(count, deck.length);
  for (let i = 0; i < take; i++) {
    const j = i + Math.floor(rand() * (deck.length - i));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck.slice(0, take);
}

function seedOf(text) {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)) % 2147483647;
  return hash;
}

function fillMissing(kinds, entries, pool, species) {
  const free = pool.filter((id) => !entries.some(([kind]) => kinds[kind].id === id));
  for (const [kind, entry] of entries) {
    if (kinds[kind].id !== null || free.length === 0 || kind === UNKNOWN) continue;
    const [id] = free.splice(seedOf(kind) % free.length, 1);
    kinds[kind] = kindOf(kind, entry, id, species[id]);
  }
}

function kindEntries(config, extra) {
  const known = new Set([UNKNOWN, ...Object.keys(config.kinds)]);
  const added = extra
    .filter((name, index) => !known.has(name) && extra.indexOf(name) === index)
    .map((name) => [name, { label: kindLabel(name), species: config.unknown.species }]);
  return [[UNKNOWN, config.unknown], ...Object.entries(config.kinds), ...added];
}

function kindOf(kind, entry, id, item) {
  return {
    label: entry.label ?? kind,
    id,
    missing: id === null,
    anims: item?.anims ?? {},
    width: item?.size?.[0] ?? 0,
    walk: item?.walk ?? null,
  };
}

function freePool(manifest, barred) {
  const seen = new Set(barred);
  return (manifest?.pool ?? []).filter((id) => {
    if (!manifest.species[id] || seen.has(dexOf(id))) return false;
    seen.add(dexOf(id));
    return true;
  });
}

export function drawSpecies(names, manifest, rand, avoid) {
  const drawn = draw(freePool(manifest, avoid), names.length, rand);
  return Object.fromEntries(drawn.map((id, index) => [names[index], id]));
}

export function resolvePooled(config, team, manifest, rand, options = {}) {
  const { extra = [], held = {}, avoid = new Set() } = options;
  const species = manifest?.species ?? {};
  const entries = kindEntries(config, extra).filter(([kind]) => !(kind in held));
  const saved = team.random ? {} : team.species;
  const missing = entries.map(([kind]) => kind).filter((kind) => !species[saved[kind]]);
  const used = [...Object.values(saved), ...Object.values(held).map((item) => item.id)];
  const barred = new Set([...avoid, ...used.filter(Boolean).map(dexOf)]);
  const drawn = drawSpecies(missing, manifest, rand, barred);
  const picks = { ...saved, ...drawn };
  const spare = picks[UNKNOWN] ?? held[UNKNOWN]?.id ?? null;
  const kinds = {};
  for (const [kind, entry] of entries) {
    const id = species[picks[kind]] ? picks[kind] : spare;
    kinds[kind] = kindOf(kind, entry, id, species[id]);
  }
  const kept = team.random || Object.keys(drawn).length === 0;
  return { kinds, species: kept ? team.species : { ...team.species, ...drawn } };
}

export function resolveTeam(config, team, manifest, rand, options = {}) {
  const { extra = [], held = {}, avoid = new Set() } = options;
  const species = manifest?.species ?? {};
  const taken = new Set(Object.values(held).map((item) => item.id));
  const entries = kindEntries(config, extra).filter(([kind]) => !(kind in held));
  const barred = team?.random ? avoid : new Set();
  const pool = (manifest?.pool ?? []).filter(
    (id) => species[id] && !taken.has(id) && !barred.has(dexOf(id))
  );
  const drawn = team?.random ? draw(pool, entries.length, rand) : null;
  const kinds = {};
  entries.forEach(([kind, entry], index) => {
    const override = team?.species?.[kind];
    let id = null;
    if (drawn) {
      id = drawn[index] ?? null;
    } else if (override && species[override]) {
      id = override;
    } else {
      id = findEntry(species, entry);
    }
    kinds[kind] = kindOf(kind, entry, id, species[id]);
  });
  fillMissing(kinds, entries, pool, species);
  return kinds;
}

export function emptyTeam() {
  return { random: false, species: {} };
}

export function teamFrom(value) {
  const raw = value?.species;
  const entries = raw && typeof raw === "object" ? Object.entries(raw) : [];
  return {
    random: value?.random === true,
    species: Object.fromEntries(entries.filter(([, id]) => typeof id === "string")),
  };
}

export function readTeam(text) {
  try {
    return teamFrom(JSON.parse(text));
  } catch {
    return emptyTeam();
  }
}

export function teamShape(team) {
  return { random: team.random === true, species: team.species ?? {} };
}

export function writeTeam(team) {
  return `${JSON.stringify(teamShape(team))}\n`;
}
