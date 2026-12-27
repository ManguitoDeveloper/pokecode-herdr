/** @import PokeCodeView from "../view.js" */

/** @param {PokeCodeView} view */
export function reduced(view) {
  return view.motion.reduced() || view.pc?.reduced() === true;
}
