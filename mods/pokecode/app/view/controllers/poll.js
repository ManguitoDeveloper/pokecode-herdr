/** @import PokeCodeView from "../view.js" */
import { spaces } from "herdr";
import { linesOf } from "../../../features/field/utils/order.js";
import { wakeAt } from "../../../features/field/utils/wake.js";
import { shownTab } from "../../../features/transition/transition.js";
import { bump } from "../../../shared/lib/io/stats.js";
import { MOTION } from "../../../shared/theme/tokens.js";
import { reduced } from "../utils/reduced.js";
import { grid } from "../utils/viewport.js";
import { DATA_MS } from "../view.constants.js";
import { pruneCreatureMenu } from "./creatures.js";
import { focusMoved, watchFocus } from "./motion.js";
import { parked } from "./focus-hold.js";
import { advance } from "./tick.js";

const NO_HERD = Object.freeze({
  creatures: new Map(),
  trainers: new Map(),
  followers: new Map(),
});

/** @param {PokeCodeView} view */
function schedule(view) {
  if (!view.clock.shown()) return;
  const now = view.clock.now();
  const still = parked(view);
  const state = {
    herd: still ? NO_HERD : view.herd,
    bubbles: view.bubbles,
    says: view.says,
    clocked: view.clocked,
    ranks: view.stack,
    marks: view.marks,
    lines: view.maps && !still ? linesOf(grid(view), view.world.shelter) : [],
    grid: view.maps && !still && !reduced(view) ? grid(view) : null,
    now,
  };
  const at = wakeAt(state);
  view.clock.wake(at, (cx) => fire(view, cx, at));
}

/** @param {PokeCodeView} view */
function run(view, cx, due) {
  view.dueAt = due;
  const changed = advance(view, cx);
  schedule(view);
  return changed;
}

/** @param {PokeCodeView} view */
function pause(view) {
  view.clock.cancel();
  view.wasShown = false;
}

/** @param {PokeCodeView} view */
function fire(view, cx, at) {
  bump("wakes");
  if (!view.clock.shown()) {
    pause(view);
    return;
  }
  if (run(view, cx, at)) cx.notify();
}

/** @param {PokeCodeView} view */
function arm(view) {
  view.pollMs = view.clock.shown() ? DATA_MS : MOTION.probeMs;
  view.pollAt = view.clock.now() + view.pollMs;
  view.poll = view.clock.every(view.pollMs, (cx) => poll(view, cx));
}

/** @param {PokeCodeView} view */
function retime(view, shown) {
  if (shown === (view.pollMs === DATA_MS)) {
    view.pollAt = view.clock.now() + view.pollMs;
    return;
  }
  view.poll?.cancel();
  arm(view);
}

/** @param {PokeCodeView} view */
function poll(view, cx) {
  const due = view.pollAt;
  const shown = view.clock.shown();
  retime(view, shown);
  if (!shown) {
    pause(view);
    bump("hidden.s", MOTION.probeMs / 1000);
    return;
  }
  watchFocus(view);
  if (run(view, cx, due) || pruneCreatureMenu(view)) cx.notify();
}

/** @param {PokeCodeView} view */
export function startPoll(view) {
  arm(view);
}

/** @param {PokeCodeView} view */
export function rearm(view) {
  schedule(view);
}

/** @param {PokeCodeView} view */
export function noteVisible(view) {
  if (view.clock.shown() || !view.wasShown) return;
  pause(view);
  view.poll?.cancel();
  arm(view);
}

/** @param {PokeCodeView} view */
function tabChanged(view) {
  const shown = shownTab(spaces());
  return shown !== null && shown !== view.shown;
}

/** @param {PokeCodeView} view */
export function noteShown(view) {
  if (view.queued || !view.clock.shown()) return;
  const back = !view.wasShown;
  if (!back && !tabChanged(view) && !focusMoved(view)) return;
  view.queued = true;
  if (back) {
    view.poll?.cancel();
    arm(view);
  }
  view.clock.after(0, (cx) => {
    view.queued = false;
    watchFocus(view);
    if (run(view, cx, null)) cx.notify();
  });
}
