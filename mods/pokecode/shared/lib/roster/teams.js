import { DEFAULT_ID, harnessOf } from "../harness/harness.js";
import { HARNESS_BY_ID } from "../harness/harness.registry.js";
import { dexOf, emptyTeam, resolvePooled, resolveTeam, teamFrom, teamShape } from "./species.js";

export const TEAM_IDS = Object.freeze(Object.keys(HARNESS_BY_ID));
const MASCOT_DEX = Object.values(HARNESS_BY_ID).map((harness) => harness.mascot.species);
const UNKNOWN = "unknown";
const SEPARATOR = "/";

export function kindKey(id, type) {
  return id === DEFAULT_ID ? type : `${id}${SEPARATOR}${type}`;
}

export function isGuestKey(key) {
  return key.includes(SEPARATOR);
}

export function typeOfKey(key) {
  return key.slice(key.indexOf(SEPARATOR) + 1);
}

export function keyOfHelper(cast, harness, type) {
  const id = harness ?? DEFAULT_ID;
  if (harnessOf(id).id !== id) return UNKNOWN;
  const own = kindKey(id, type);
  if (Object.hasOwn(cast, own)) return own;
  const spare = kindKey(id, UNKNOWN);
  return Object.hasOwn(cast, spare) ? spare : UNKNOWN;
}

export function kindOfHelper(cast, harness, type) {
  return cast[keyOfHelper(cast, harness, type)];
}

export function emptyTeams() {
  return Object.fromEntries(TEAM_IDS.map((id) => [id, emptyTeam()]));
}

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function readTeams(text) {
  const value = parsed(text);
  return Object.fromEntries(
    TEAM_IDS.map((id) => [id, teamFrom(value?.[id] ?? (id === DEFAULT_ID ? value : null))])
  );
}

export function canReplace(text) {
  return String(text ?? "").trim() === "" || parsed(text) !== null;
}

export function writeTeams(teams) {
  const kept = TEAM_IDS.filter(
    (id) => id === DEFAULT_ID || teams[id].random || Object.keys(teams[id].species).length > 0
  );
  return `${JSON.stringify({
    ...teamShape(teams[DEFAULT_ID]),
    ...Object.fromEntries(kept.map((id) => [id, teamShape(teams[id])])),
  })}\n`;
}

function speciesOfOthers(id, teams, kindsByHarness) {
  const ids = TEAM_IDS.filter((other) => other !== id).flatMap((other) => [
    ...Object.values(kindsByHarness[other]).map((kind) => kind.id),
    ...(teams[other].random ? [] : Object.values(teams[other].species)),
  ]);
  return new Set(ids.filter(Boolean).map(dexOf));
}

const isPooled = (config, id) => config.teams[id]?.draw === "pool";

function defaultDex(config, manifest) {
  const kinds = resolveTeam(config.teams[DEFAULT_ID], emptyTeam(), manifest, Math.random);
  return Object.values(kinds)
    .filter((kind) => kind.id !== null)
    .map((kind) => dexOf(kind.id));
}

export function barredSpecies(id, { config, manifest, teams, kindsByHarness }) {
  const defaults = isPooled(config, id) ? defaultDex(config, manifest) : [];
  return new Set([...MASCOT_DEX, ...defaults, ...speciesOfOthers(id, teams, kindsByHarness)]);
}

export function hiddenSpecies(id, config, teams, kindsByHarness) {
  const others = speciesOfOthers(id, teams, kindsByHarness);
  return isPooled(config, id) ? new Set([...MASCOT_DEX, ...others]) : others;
}

export function resolveRoster(id, source, { rand, extra, held }) {
  const { config, manifest, teams } = source;
  const options = { extra, held, avoid: barredSpecies(id, source) };
  const roster = config.teams[isPooled(config, id) ? DEFAULT_ID : id];
  if (isPooled(config, id)) return resolvePooled(roster, teams[id], manifest, rand, options);
  return {
    kinds: resolveTeam(roster, teams[id], manifest, rand, options),
    species: teams[id].species,
  };
}
