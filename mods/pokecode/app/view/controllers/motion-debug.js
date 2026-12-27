/** @import PokeCodeView from "../view.js" */
import { createWatch } from "../../../features/field/components/debug/controllers/watch.js";

/** @param {PokeCodeView} view */
export function setMotionDebug(view, on) {
  view.motionDebug = on === true ? createWatch() : null;
}

/** @param {PokeCodeView} view */
export function toggleMotionDebug(view, cx) {
  setMotionDebug(view, view.motionDebug === null);
  cx.notify();
}
