import { DEFAULT_ID, harnessOf, teamOf } from "../../../../../shared/lib/harness/harness.js";
import { isGuestKey } from "../../../../../shared/lib/roster/teams.js";
import { TEAM } from "../../../../../shared/theme/tokens.js";

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i;
const LUMA = [0.2126, 0.7152, 0.0722];
const LIGHT_FROM = 0.75;
const DARK_TO = 0.35;

function shadeOf(fill) {
  const parts = HEX.exec(fill ?? "");
  if (parts === null) return null;
  const luma =
    LUMA.reduce((sum, weight, at) => sum + weight * parseInt(parts[at + 1], 16), 0) / 255;
  if (luma >= LIGHT_FROM) return "light";
  return luma <= DARK_TO ? "dark" : null;
}

export function creatureHarness(creature) {
  if (!isGuestKey(creature.kind)) return DEFAULT_ID;
  return creature.kind.slice(0, creature.kind.indexOf("/"));
}

export function trainerHarness(herd, trainer) {
  if (trainer.harness) return trainer.harness;
  const guest = [...herd.creatures.values()].find(
    (creature) => creature.lead === trainer.key && isGuestKey(creature.kind)
  );
  return guest === undefined ? DEFAULT_ID : creatureHarness(guest);
}

export function mixedTeams(herd) {
  const tagged = [...herd.creatures.values()].filter((creature) => creature.helperKey !== null);
  if (tagged.some((creature) => isGuestKey(creature.kind))) return true;
  return [...herd.trainers.values()].some(
    (trainer) => (trainer.harness ?? DEFAULT_ID) !== DEFAULT_ID
  );
}

export function teamColour(harness, fill) {
  const team = teamOf(harnessOf(harness));
  const shade = shadeOf(fill);
  if (!team || shade === null) return null;
  return TEAM[team.id][shade];
}
