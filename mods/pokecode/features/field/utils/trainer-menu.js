import {
  isTrainer,
  resolveTrainer,
  trainerIcon,
  trainerVariant,
  walkers,
} from "../../../shared/lib/roster/trainer.js";
import { spritePath } from "../../../shared/assets/assets.js";
import { RANDOM, choiceOf } from "./map-choice.js";
import { THUMB, titleCase } from "./map-menu.js";

const FALLBACK_SIZE = [60, 56];

export const ALL = "all";
export const ALL_GAMES = "All games";
export const WALKS_LABEL = "Walks on the map";

const TRAINER_GROUPS = {
  protagonists: "Protagonists",
  rivals: "Rivals",
  "gym-leaders": "Gym leaders",
  "elite-four": "Elite Four",
  champions: "Champions",
  "frontier-brains": "Frontier brains",
  professors: "Professors",
};
export const TRAINER_SECTIONS = Object.values(TRAINER_GROUPS);
export const TRAINER_CATEGORIES = [
  { key: ALL, label: "All" },
  ...Object.entries(TRAINER_GROUPS).map(([key, label]) => ({ key, label })),
];
export const DEFAULT_FILTERS = { walks: true, category: ALL, game: ALL };

function placedIn(file, width, height, left, top) {
  return { file, width, height, left, top };
}

function bustThumb(id, [width, height]) {
  const scale = THUMB.height / Math.min(width, height);
  const fitted = [Math.round(width * scale), Math.round(height * scale)];
  return placedIn(
    spritePath("trainer", `${id}/portrait.png`),
    fitted[0],
    fitted[1],
    Math.round((THUMB.width - fitted[0]) / 2),
    0
  );
}

export function trainerThumb(manifest, id) {
  const listed = manifest?.trainer?.roster?.[id];
  if (listed && !listed.walker) return bustThumb(id, listed.portrait);
  const [width, height] = listed?.size ?? manifest?.trainer?.size ?? FALLBACK_SIZE;
  const scale = Math.min(1, THUMB.width / width, THUMB.height / height);
  const fitted = [Math.round(width * scale), Math.round(height * scale)];
  return placedIn(
    spritePath("trainer", `${id}/still-0@half.png`),
    fitted[0],
    fitted[1],
    Math.round((THUMB.width - fitted[0]) / 2),
    Math.round((THUMB.height - fitted[1]) / 2)
  );
}

function rosterNote(listed) {
  return [listed.region, listed.debut].filter(Boolean).join(" · ");
}

export function trainerRows(manifest) {
  return Object.entries(manifest?.trainer?.roster ?? {}).map(([id, item]) => ({
    key: id,
    name: item.name,
    note: rosterNote(item),
    thumb: trainerThumb(manifest, id),
    group: TRAINER_GROUPS[item.group] ?? titleCase(item.group),
    category: item.group,
    walker: item.walker,
    debut: item.debut ?? null,
  }));
}

export function applyFilter(filters, key, value) {
  return { ...filters, [key]: value };
}

export function filterRows(rows, filters, keep = null) {
  return rows.filter((row) => {
    if (row.key === keep) return true;
    if (filters.walks && !row.walker) return false;
    if (filters.category !== ALL && row.category !== filters.category) return false;
    return filters.game === ALL || row.debut === filters.game;
  });
}

export function gameOptions(rows, filters, order = []) {
  const pool = filterRows(rows, { ...filters, game: ALL });
  const counts = new Map();
  for (const row of pool) {
    if (row.debut) counts.set(row.debut, (counts.get(row.debut) ?? 0) + 1);
  }
  const names = [...order, ...[...counts.keys()].filter((name) => !order.includes(name))];
  const items = names
    .filter((name) => counts.has(name) || name === filters.game)
    .map((name) => ({ key: name, label: name, count: counts.get(name) ?? 0 }));
  return { all: pool.length, items };
}

export function trainerKey(choice, roster, aliases = null) {
  const id = resolveTrainer(aliases, choice);
  return isTrainer(roster, id) ? id : RANDOM;
}

export function chosenTrainer(choices, tab, roster, aliases = null) {
  if (!choices) return null;
  const id = resolveTrainer(aliases, choiceOf(choices, tab));
  return isTrainer(roster, id) ? id : null;
}

export function trainerMenu(manifest, choices, tab, keys) {
  const roster = manifest?.trainer?.roster;
  const aliases = manifest?.trainer?.aliases;
  const chosen = chosenTrainer(choices, tab, roster, aliases);
  const first = keys[0];
  return {
    rows: trainerRows(manifest),
    games: manifest?.trainer?.games ?? [],
    shown:
      first === undefined ? null : trainerVariant(walkers(manifest), keys, first, chosen, roster),
    choice: trainerKey(choiceOf(choices, tab), roster, aliases),
    fallback: trainerKey(choices.default, roster, aliases),
  };
}

export function ownerTrainerIcon(manifest, choices, tab, keys, box) {
  if (keys.length === 0) return null;
  const roster = manifest?.trainer?.roster;
  const chosen = chosenTrainer(choices, tab, roster, manifest?.trainer?.aliases);
  return trainerIcon(
    manifest,
    trainerVariant(walkers(manifest), keys, keys[0], chosen, roster),
    box
  );
}
