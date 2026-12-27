/** @import PokeCodeView from "../view.js" */
import { readTextFile, writeTextFile } from "herdr";
import { handPoses, isDouble, keepHovered } from "../../../features/field/utils/hand.js";
import { pet } from "../../../features/field/controllers/herd.js";
import { helperMenu } from "../../../features/field/utils/creature-menu.js";
import { chosenTrainer } from "../../../features/field/utils/trainer-menu.js";
import { writeHidden } from "../../../shared/lib/io/hidden.js";
import { portraitPair } from "../../../shared/lib/roster/portraits/portraits.js";
import { drawSpecies, emptyTeam } from "../../../shared/lib/roster/species.js";
import {
  TEAM_IDS,
  barredSpecies,
  canReplace,
  emptyTeams,
  kindKey,
  readTeams,
  resolveRoster,
  writeTeams,
} from "../../../shared/lib/roster/teams.js";
import { menuKeyStep, openMenu } from "../../../shared/utils/menu-state.js";

/** @param {PokeCodeView} view */
export function openLead(view, key, cx) {
  if (view.pc === null || view.pc.covers(view.pointer)) return;
  view.pc.openLead(key, cx);
}

/** @param {PokeCodeView} view */
function petCreature(view, id, now, cx) {
  if (pet(view.herd, id, now)) cx.notify();
}

/** @param {PokeCodeView} view */
export function tap(view, id, cx) {
  if (view.pc?.covers(view.pointer)) return;
  view.pc?.openHelper(view.herd.creatures.get(id)?.helperKey ?? null, cx);
  const now = view.clock.now();
  const last = view.lastTap;
  if (isDouble(last, id, now)) {
    view.lastTap = null;
    view.cardId = last.card;
    petCreature(view, id, now, cx);
    return;
  }
  view.lastTap = { id, at: now, card: view.cardId };
  view.cardId = id;
  cx.notify();
}

/** @param {PokeCodeView} view */
export function dismissCard(view, cx) {
  if (view.pc?.covers(view.pointer)) return;
  view.cardId = null;
  cx.notify();
}

/** @param {PokeCodeView} view */
export function hover(view, id, hovered, cx) {
  const before = view.over.size > 0;
  if (hovered) view.over.add(id);
  if (!hovered) view.over.delete(id);
  if (before !== view.over.size > 0) cx.notify();
}

/** @param {PokeCodeView} view */
export function pruneOver(view) {
  const rendered = new Set(view.seen);
  for (const id of view.picker.hovers) rendered.add(`picker:${id}`);
  const kept = keepHovered(view.over, rendered);
  if (kept === view.over) return false;
  view.over = kept;
  return true;
}

/** @param {PokeCodeView} view */
export function handDuration(view, name) {
  return handPoses(view.manifest)?.[name]?.ms ?? 0;
}

export function rostersOf(team, kinds, types) {
  const others = TEAM_IDS.slice(1);
  return {
    teams: { ...emptyTeams(), claude: team },
    kindsByHarness: { claude: kinds, ...Object.fromEntries(others.map((id) => [id, {}])) },
    typesByHarness: {
      claude: types,
      ...Object.fromEntries(others.map((id) => [id, new Set()])),
    },
  };
}

/** @param {PokeCodeView} view */
function recast(view) {
  for (const id of TEAM_IDS)
    for (const [type, item] of Object.entries(view.kindsByHarness[id]))
      view.cast[kindKey(id, type)] = item;
}

function noteDraws(view, id, before, species) {
  const drawn = Object.entries(species)
    .filter(([kind, dex]) => before[kind] !== dex)
    .map(([kind, dex]) => ({ id, kind, was: before[kind], species: dex }));
  view.pendingDraws = [...(view.pendingDraws ?? []), ...drawn];
}

/** @param {PokeCodeView} view */
function resolveFor(view, id, held) {
  const { kinds, species } = resolveRoster(id, view, {
    rand: view.rand,
    extra: [...view.typesByHarness[id]],
    held,
  });
  const before = view.teams[id].species;
  const changed = species !== before;
  view.teams[id].species = species;
  if (changed) noteDraws(view, id, before, species);
  return { kinds, changed };
}

/**
 * @param {PokeCodeView} view
 * @param {readonly string[]} [ids]
 */
export function applyKinds(view, ids = TEAM_IDS) {
  let drawn = false;
  for (const id of ids) {
    const { kinds, changed } = resolveFor(view, id);
    Object.assign(view.kindsByHarness[id], kinds);
    drawn ||= changed;
  }
  recast(view);
  return drawn;
}

/** @param {PokeCodeView} view */
async function saveTeams(view) {
  view.pendingDraws = [];
  const text = writeTeams(view.teams);
  await writeHidden(view.teamPath, text, view.teamText);
  view.teamText = text;
}

function withDraws(saved, draws) {
  for (const { id, kind, was, species } of draws) {
    if (saved[id].species[kind] === was) saved[id].species[kind] = species;
  }
  return saved;
}

/** @param {PokeCodeView} view */
async function mergeDraws(view) {
  const draws = view.pendingDraws ?? [];
  view.pendingDraws = [];
  if (draws.length === 0) return;
  try {
    const known = await readTextFile(view.teamPath);
    if (!canReplace(known)) return;
    const merged = withDraws(readTeams(known), draws);
    const text = writeTeams(merged);
    await writeTextFile(view.teamPath, text, known);
    for (const [id, team] of Object.entries(view.teams)) Object.assign(team, merged[id]);
    view.teamText = text;
  } catch {
    view.pendingDraws = [...draws, ...view.pendingDraws];
  }
}

/** @param {PokeCodeView} view */
export function saveDrawn(view) {
  view.drawSaving = Promise.resolve(view.drawSaving).then(() => mergeDraws(view));
  return view.drawSaving;
}

/**
 * @param {PokeCodeView} view
 * @param {string[]} names
 */
export function addKinds(view, names, id = "claude") {
  for (const name of names) view.typesByHarness[id].add(name);
  if (view.config === null) return;
  const shown = view.kindsByHarness[id];
  const { kinds, changed } = resolveFor(view, id, shown);
  for (const [kind, item] of Object.entries(kinds)) shown[kind] ??= item;
  recast(view);
  if (changed) saveDrawn(view);
}

/** @param {PokeCodeView} view */
export function applyTeam(view, cx, id = "claude") {
  applyKinds(view, [id]);
  cx.notify();
  cx.spawn(() => saveTeams(view));
}

/** @param {PokeCodeView} view */
export function redrawTeam(view, cx, id) {
  const names = Object.keys(view.kindsByHarness[id]);
  const drawn = drawSpecies(names, view.manifest, view.rand, barredSpecies(id, view));
  Object.assign(view.teams[id], emptyTeam(), { species: drawn });
  applyTeam(view, cx, id);
}

/** @param {PokeCodeView} view */
export function portraitsOf(view, agent) {
  const roster = view.manifest?.trainer?.roster;
  const pick = chosenTrainer(
    view.stores.trainer.choices,
    view.world.tab,
    roster,
    view.manifest?.trainer?.aliases
  );
  return portraitPair({
    agent,
    manifest: view.manifest,
    keys: [...view.herd.trainers.keys()],
    pick,
  });
}

/** @param {PokeCodeView} view */
function menuItems(view, target) {
  if (target.kind === "trainer") return view.pc.agentMenu(target.key);
  const creature = view.herd.creatures.get(target.key);
  if (creature === undefined) return [];
  const { on } = view;
  return helperMenu(creature, {
    following: view.camera.follow === creature.id,
    actions: {
      open: (key, cx) => view.pc.openHelper(key, cx),
      follow: (id, cx) => on.follow(id, cx),
      unfollow: (cx) => on.unfollow(cx),
      peek: (terminal) => on.peek(terminal),
    },
  });
}

/** @param {PokeCodeView} view */
export function openCreatureMenu(view, target, at, cx) {
  if (view.pc === null || view.mode === "carry" || view.pc.covers(at)) return;
  const menu = openMenu(at, menuItems(view, target));
  if (menu === null) return;
  view.creatureMenu = { ...menu, target };
  view.creatureMenuFocus.focus();
  cx.notify();
}

/** @param {PokeCodeView} view */
export function pickCreatureMenu(view, item, cx) {
  view.creatureMenu = null;
  item.run(cx);
  cx.notify();
}

/** @param {PokeCodeView} view */
export function keyCreatureMenu(view, event, cx) {
  const step = menuKeyStep(view.creatureMenu, event);
  if (!step.handled) return;
  cx.stop_propagation();
  view.creatureMenu = step.next;
  step.pick?.run(cx);
  cx.notify();
}

/** @param {PokeCodeView} view */
export function dismissCreatureMenu(view, cx) {
  if (view.creatureMenu === null) return;
  view.creatureMenu = null;
  cx.notify();
}

/** @param {PokeCodeView} view */
export function pruneCreatureMenu(view) {
  const target = view.creatureMenu?.target;
  if (target === undefined) return false;
  const herd = target.kind === "trainer" ? view.herd.trainers : view.herd.creatures;
  if (herd.has(target.key)) return false;
  view.creatureMenu = null;
  return true;
}
