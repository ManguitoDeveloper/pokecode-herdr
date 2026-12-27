/** @import PokeCodeView from "../view.js" */
import { haltHerd, wakeHerd } from "../../../features/field/controllers/hold.js";
import { step } from "../../../features/field/controllers/herd.js";

/** @param {PokeCodeView} view */
export function parked(view) {
  return !view.windowActive && view.frozenAt !== null;
}

/** @param {PokeCodeView} view */
export function thaw(view, now) {
  if (!view.windowActive || view.frozenAt === null) return;
  wakeHerd(view.frozenWorld.herd, now - view.frozenAt);
  view.frozenAt = null;
  view.frozenWorld = null;
}

/** @param {PokeCodeView} view */
export function leaveFrozen(view, now) {
  if (view.frozenAt === null) return;
  wakeHerd(view.frozenWorld.herd, now - view.frozenAt);
  view.frozenAt = now;
}

/** @param {PokeCodeView} view */
export function enterFrozen(view) {
  if (view.frozenAt === null) return;
  view.frozenWorld = view.world;
  haltHerd(view.herd, view.frozenAt);
}

/** @param {PokeCodeView} view */
export function stepField(view, now, inputs) {
  if (view.windowActive) return step(view.herd, now, inputs, Math.random);
  const first = view.frozenAt === null;
  if (first) {
    view.frozenAt = now;
    view.frozenWorld = view.world;
  }
  const changed = step(view.herd, view.frozenAt, inputs, Math.random);
  const stopped = haltHerd(view.herd, view.frozenAt);
  return changed || (first && stopped);
}
