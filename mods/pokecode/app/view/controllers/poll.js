/** @import PokeCodeView from "../view.js" */
import { spaces } from "herdr";
import { linesOf } from "../../../features/field/utils/order.js";
import { wakeAt } from "../../../features/field/utils/wake.js";
import { shownTab } from "../../../features/transition/transition.js";
import { guarded } from "../../../shared/lib/clock/one-shot.js";
import { bump } from "../../../shared/lib/io/stats.js";
import { MOTION } from "../../../shared/theme/tokens.js";
import { reduced } from "../utils/reduced.js";
import { grid } from "../utils/viewport.js";
import { DATA_MS } from "../view.constants.js";
import { pruneCreatureMenu } from "./creatures.js";
import { focusMoved, watchFocus } from "./motion.js";
import { parked } from "./focus-hold.js";
import { lateness, note, noteLate, stepFailed, stepPassed, watchBlank } from "./pulse.js";
import { advance } from "./tick.js";

const NO_HERD = Object.freeze({
  creatures: new Map(),
  trainers: new Map(),
  followers: new Map(),
});

/** @param {PokeCodeView} view */
function schedule(view, floor = 0) {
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
  let at = wakeAt(state);
  if (floor > 0) {
    view.clock.cancel();
    at = Math.max(at ?? 0, now + floor);
  }
  view.clock.wake(at, (cx) => fire(view, cx, at));
}

/** @param {PokeCodeView} view */
function run(view, cx, due) {
  view.health.steps += 1;
  view.dueAt = due;
  let changed = false;
  const stepped = guarded(() => (changed = advance(view, cx)));
  const set = guarded(() => schedule(view, stepped === null ? 0 : DATA_MS));
  const failed = stepped ?? set;
  if (failed === null) {
    stepPassed(view);
    return changed;
  }
  view.wasShown = view.clock.shown();
  stepFailed(view, failed.error);
  return false;
}

/** @param {PokeCodeView} view */
function pause(view) {
  if (view.wasShown) note(view, "hidden");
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
function focus(view) {
  const was = view.windowActive;
  watchFocus(view);
  if (was && !view.windowActive) note(view, "resting");
  if (!was && view.windowActive) view.levels?.expire();
}

/** @param {PokeCodeView} view */
function step(view, cx, due) {
  focus(view);
  if (run(view, cx, due)) cx.notify();
}

/** @param {PokeCodeView} view */
function soon(view, due) {
  view.health.soon.queue((cx) => step(view, cx, due));
}

/** @param {PokeCodeView} view */
function repair(view, shared = view.timers?.repair() ?? 0) {
  const { tick, alarm, quick, wipe } = lateness(view);
  if (tick) {
    view.poll.cancel();
    arm(view);
  }
  if (alarm) view.clock.cancel();
  if (quick) view.health.soon.cancel();
  const map = Math.max(tick, alarm, quick, wipe);
  const late = Math.max(map, shared);
  if (late > 0) noteLate(view, late);
  return map;
}

/** @param {PokeCodeView} view */
function beat(view, cx, shared) {
  view.health.record?.flush();
  const late = repair(view, shared);
  if (late > 0) step(view, cx, view.clock.now() - late);
  if (!view.clock.shown()) return;
  watchBlank(view);
  view.levels?.tidy();
  for (const part of [view.walkers, view.tagViews, view.hand, view.assets, view.pages])
    part?.retry();
}

/** @param {PokeCodeView} view */
function poll(view, cx) {
  view.health.ticks += 1;
  view.health.record?.flush();
  const due = view.pollAt;
  const shown = view.clock.shown();
  retime(view, shown);
  if (!shown) {
    pause(view);
    bump("hidden.s", MOTION.probeMs / 1000);
    return;
  }
  repair(view);
  focus(view);
  if (run(view, cx, due) || pruneCreatureMenu(view)) cx.notify();
}

/** @param {PokeCodeView} view */
export function startPoll(view) {
  arm(view);
}

/** @param {PokeCodeView} view */
export function rearm(view) {
  const failed = guarded(() => schedule(view));
  if (failed !== null) stepFailed(view, failed.error);
}

/** @param {PokeCodeView} view */
export function watchBeat(view) {
  view.health.onRebuild = () => soon(view, null);
  view.timers.onBeat((cx, late) => beat(view, cx, late));
}

/** @param {PokeCodeView} view */
export function noteRedraw(view) {
  view.health.redraws += 1;
  view.assets?.retry();
  view.pages?.retry();
  const late = repair(view);
  if (late > 0) soon(view, view.clock.now() - late);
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
  if (view.health.soon.pending() || !view.clock.shown()) return;
  const back = !view.wasShown;
  if (!back && !tabChanged(view) && !focusMoved(view)) return;
  if (back) {
    view.levels?.expire();
    view.poll?.cancel();
    arm(view);
  }
  soon(view, null);
}
