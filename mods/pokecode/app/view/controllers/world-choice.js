/** @import PokeCodeView from "../view.js" */
import {
  RANDOM,
  choiceOf,
  indexOfChoice,
  keyIn,
  keyOf,
  pruneChoices,
  setChoice,
  setDefault,
  writeChoices,
} from "../../../features/field/utils/map-choice.js";
import { groundClass, groundFile, kitIds } from "../../../features/field/utils/camps.js";
import { trainerMenu } from "../../../features/field/utils/trainer-menu.js";
import { randomMap } from "../../../features/field/controllers/world.js";
import { writeHidden } from "../../../shared/lib/io/hidden.js";
import { landCamp, transition } from "./wipe.js";

/** @param {PokeCodeView} view */
export function mapMenu(view) {
  if (!view.maps) return { rows: [], shown: null, choice: RANDOM, fallback: RANDOM };
  return {
    rows: view.rows,
    shown: view.maps.maps[view.world.map]?.file ?? null,
    choice: keyOf(choiceOf(view.stores.map.choices, view.world.tab), view.maps),
    fallback: keyOf(view.stores.map.choices.default, view.maps),
  };
}

/** @param {PokeCodeView} view */
export function trainerChoices(view) {
  return trainerMenu(view.manifest, view.stores.trainer.choices, view.world.tab, [
    ...view.herd.trainers.keys(),
  ]);
}

/** @param {PokeCodeView} view */
export function campMenu(view) {
  const ids = kitIds(view.kits);
  return {
    rows: view.campRows,
    shown: view.world.camp?.id ?? null,
    choice: keyIn(choiceOf(view.stores.camp.choices, view.world.tab), ids),
    fallback: keyIn(view.stores.camp.choices.default, ids),
  };
}

/** @param {PokeCodeView} view */
export function campScene(view) {
  const kit = view.world.camp;
  if (!kit) return null;
  const file = view.maps.maps[view.world.map]?.file;
  const name = groundClass(view.kits, file);
  return { kit, ground: groundFile(kit, name), name };
}

/** @param {PokeCodeView} view */
function saveStore(view, name) {
  const store = view.stores[name];
  if (store.path === null) return;
  const text = writeChoices(store.choices);
  const known = store.text;
  store.text = text;
  writeHidden(store.path, text, known);
}

/** @param {PokeCodeView} view */
export function dropChoices(view, live) {
  for (const [name, store] of Object.entries(view.stores)) {
    const kept = pruneChoices(store.choices, live);
    if (kept === store.choices) continue;
    store.choices = kept;
    saveStore(view, name);
  }
}

/** @param {PokeCodeView} view */
export function defaultMap(view) {
  view.stores.map.choices = setDefault(view.stores.map.choices, mapMenu(view).choice);
  saveStore(view, "map");
}

/** @param {PokeCodeView} view */
export function defaultCamp(view) {
  view.stores.camp.choices = setDefault(view.stores.camp.choices, campMenu(view).choice);
  saveStore(view, "camp");
}

/** @param {PokeCodeView} view */
export function defaultTrainer(view) {
  view.stores.trainer.choices = setDefault(
    view.stores.trainer.choices,
    trainerChoices(view).choice
  );
  saveStore(view, "trainer");
}

/** @param {PokeCodeView} view */
export function chooseTrainer(view, key, cx) {
  view.stores.trainer.choices = setChoice(view.stores.trainer.choices, view.world.tab, key);
  saveStore(view, "trainer");
  cx.notify();
}

/** @param {PokeCodeView} view */
export function applyMap(view, tab, next, cx) {
  transition(view, cx, (cx) => view.landMap(tab, next, cx));
}

/** @param {PokeCodeView} view */
function applyCamp(view, tab, kit, cx) {
  transition(view, cx, (cx) => landCamp(view, tab, kit, cx));
}

/** @param {PokeCodeView} view */
export function chooseMap(view, key, cx) {
  const tab = view.world.tab;
  view.stores.map.choices = setChoice(view.stores.map.choices, tab, key);
  saveStore(view, "map");
  const others = [...view.book.worlds.values()]
    .filter((other) => other !== view.world)
    .map((other) => other.map);
  const next =
    key === RANDOM
      ? randomMap(others, view.world.map, view.maps.maps.length, Math.random)
      : indexOfChoice(key, view.maps);
  if (next === null || next === view.world.map) return;
  applyMap(view, tab, next, cx);
}

/** @param {PokeCodeView} view */
export function chooseCamp(view, key, cx) {
  const tab = view.world.tab;
  view.stores.camp.choices = setChoice(view.stores.camp.choices, tab, key);
  saveStore(view, "camp");
  const ids = kitIds(view.kits);
  if (ids.length === 0) return;
  const others = [...view.book.worlds.values()]
    .filter((other) => other !== view.world)
    .map((other) => ids.indexOf(other.camp?.id));
  const next =
    key === RANDOM
      ? randomMap(others, ids.indexOf(view.world.camp?.id), ids.length, Math.random)
      : ids.indexOf(key);
  if (next === -1 || view.kits.kits[next].id === view.world.camp?.id) return;
  applyCamp(view, tab, view.kits.kits[next], cx);
}
