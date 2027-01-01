/** @import PokeCodeView from "../view.js" */
import {
  CLOSE_MS,
  OPEN_MS,
  begin,
  open,
  phase,
  swapLate,
} from "../../../features/transition/transition.js";
import { retarget } from "../../../features/field/controllers/world.js";
import { repaints } from "../../../features/transition/utils/battle.js";
import { WIPE_TICK_MS } from "../view.constants.js";
import { reduced } from "../utils/reduced.js";
import { release } from "./grab.js";
import { fieldTab, helpers } from "./live.js";
import { resync } from "./resync.js";

/** @param {PokeCodeView} view */
export function transition(view, cx, land) {
  if (reduced(view)) {
    land(cx);
    return;
  }
  const now = view.clock.now();
  const started = view.startWipe(cx, now);
  const wait = started ? CLOSE_MS : Math.max(0, view.wipe.at + CLOSE_MS - now);
  view.clock.after(wait, land);
}

/** @param {PokeCodeView} view */
function settleWorld(view, world, cx) {
  if (world === view.world) {
    release(view, false);
    view.over.clear();
    view.lastTap = null;
    resync(view);
  }
  cx.notify();
}

/** @param {PokeCodeView} view */
export function landMap(view, tab, next, cx) {
  const world = view.book.worlds.get(tab);
  if (!world || world.map === next) return;
  retarget(world, next, view.maps);
  settleWorld(view, world, cx);
}

/** @param {PokeCodeView} view */
export function landCamp(view, tab, kit, cx) {
  const world = view.book.worlds.get(tab);
  if (!world || world.camp?.id === kit.id) return;
  retarget(world, world.map, view.maps, kit);
  settleWorld(view, world, cx);
}

/** @param {PokeCodeView} view */
export function startWipe(view, cx, now) {
  const next = begin(view.wipe, now);
  if (next === view.wipe) return false;
  view.wipe = next;
  view.clock.after(CLOSE_MS, (cx) => swap(view, next.at, cx));
  repaintWipe(view);
  return true;
}

/** @param {PokeCodeView} view */
export function dropWipe(view) {
  view.wipeTick?.cancel();
  view.wipeTick = null;
  view.wipe = null;
}

/** @param {PokeCodeView} view */
export function dropLostWipe(view) {
  if (swapLate(view.wipe, view.clock) === 0) return false;
  dropWipe(view);
  return true;
}

/** @param {PokeCodeView} view */
function repaintWipe(view) {
  view.wipeTick?.cancel();
  view.wipeTick = null;
  if (!repaints(view.config.look.transition)) return;
  const tick = view.clock.every(WIPE_TICK_MS, (cx) => {
    cx.notify();
    if (phase(view.wipe, view.clock.now()) !== "idle") return;
    tick.cancel();
    if (view.wipeTick === tick) view.wipeTick = null;
  });
  view.wipeTick = tick;
}

/** @param {PokeCodeView} view */
function finish(view, cx) {
  if (phase(view.wipe, view.clock.now()) !== "opening") return cx.notify();
  view.clock.after(1, (cx) => finish(view, cx));
}

/** @param {PokeCodeView} view */
function swap(view, at, cx) {
  const now = view.clock.now();
  const opened = open(view.wipe, at, now);
  if (opened === view.wipe) return;
  view.wipe = opened;
  view.clock.after(OPEN_MS, (cx) => finish(view, cx));
  const wanted = fieldTab(view) ?? view.tab;
  if (wanted !== view.world.tab) view.enter(wanted, helpers(view), now);
  cx.notify();
}
