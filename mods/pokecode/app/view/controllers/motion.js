/** @import PokeCodeView from "../view.js" */
import { window } from "herdr";
import { setReduceMotion } from "../../../shared/theme/tokens.js";
import { focusGained } from "./reduce-motion.js";

/** @param {PokeCodeView} view */
export function reducedChanged(view, reduced) {
  setReduceMotion(reduced);
  view.pc?.setReduced(reduced);
  view.host.notify();
}

/** @param {PokeCodeView} view */
function activeNow(view) {
  const current = window();
  if (!current) return view.windowActive;
  return current.active === true;
}

/** @param {PokeCodeView} view */
export function watchFocus(view) {
  const active = activeNow(view);
  if (focusGained(view.windowActive, active)) view.motion.read();
  const changed = view.windowActive !== active;
  view.windowActive = active;
  if (changed) view.host.notify();
}

/** @param {PokeCodeView} view */
export function focusMoved(view) {
  return activeNow(view) !== view.windowActive;
}
