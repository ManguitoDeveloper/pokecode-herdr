/** @import PokeCodeView from "../view.js" */
import { begin, rendered } from "../../../features/field/utils/sync.js";

/** @param {PokeCodeView} view */
function arm(view) {
  if (view.syncArmed || view.sync.due === null) return;
  view.syncArmed = true;
  view.clock.after(Math.max(0, view.sync.due - view.clock.now()), (cx) => {
    view.syncArmed = false;
    if (view.sync.due === null) return;
    if (view.clock.now() < view.sync.due) {
      arm(view);
      return;
    }
    cx.notify();
  });
}

/** @param {PokeCodeView} view */
export function resync(view) {
  view.sync = begin(view.clock.now());
  arm(view);
}

/** @param {PokeCodeView} view */
export function settled(view, now) {
  view.sync = rendered(view.sync, now);
  arm(view);
}
