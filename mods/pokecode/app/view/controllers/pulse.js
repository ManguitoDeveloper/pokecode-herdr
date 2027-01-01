/** @import PokeCodeView from "../view.js" */
import { window } from "herdr";
import { emptyWorld } from "../../../features/field/controllers/world.js";
import { swapLate } from "../../../features/transition/transition.js";
import { createOneShot } from "../../../shared/lib/clock/one-shot.js";
import { errorOf, nextCopy } from "../../../shared/lib/io/pulse-record.js";
import { dropWipe } from "./wipe.js";

const REBUILD_AFTER = 5;
const REBUILD_GAP_MS = 60_000;
const LOG_GAP_MS = 60_000;
const BLANK_BEATS = 5;

/** @param {ReturnType<import("../../../shared/lib/clock/clock.js").createClock>} clock */
export function createHealth(clock) {
  return {
    copy: nextCopy(),
    ticks: 0,
    steps: 0,
    redraws: 0,
    streaks: new Map(),
    rebuiltAt: -Infinity,
    loggedAt: -Infinity,
    lateAt: -Infinity,
    blankBeats: 0,
    soon: createOneShot(clock.after, { clock }),
    record: null,
    onRebuild: null,
  };
}

/**
 * @param {PokeCodeView} view
 * @param {"late" | "restarted" | "error" | "resting" | "hidden" | "blank" | "picture"
 *   | "pages" | "part"} kind
 * @param {object} [extra]
 */
export function note(view, kind, extra) {
  const { copy, ticks, steps, redraws, record } = view.health;
  record?.add({
    at: view.clock.now(),
    copy,
    kind,
    ticks,
    steps,
    redraws,
    active: window()?.active !== false,
    shown: view.clock.shown(),
    resting: view.frozenAt !== null,
    ...extra,
  });
}

/**
 * @param {PokeCodeView} view
 * @param {string} part
 * @param {unknown} error
 */
export function notePart(view, part, error) {
  note(view, "part", { reason: part, ...errorOf(error) });
}

/** @param {PokeCodeView} view */
export function noteLate(view, late) {
  const now = view.clock.now();
  if (now - late < view.health.lateAt) return;
  view.health.lateAt = now;
  note(view, "late", { late });
}

/** @param {PokeCodeView} view */
export function watchBlank(view) {
  if (view.mask !== null) {
    view.health.blankBeats = 0;
    return;
  }
  view.health.blankBeats += 1;
  if (view.health.blankBeats !== BLANK_BEATS) return;
  note(view, "blank", { reason: view.maps === null ? "assets" : "world" });
}

/** @param {PokeCodeView} view */
export function lateness(view) {
  return {
    tick: view.poll === null ? 0 : view.clock.overdue(view.pollAt, view.pollMs),
    alarm: view.clock.late(),
    quick: view.health.soon.late(),
    wipe: swapLate(view.wipe, view.clock),
  };
}

/** @param {PokeCodeView} view */
function rebuild(view) {
  view.book.worlds.delete(view.world.tab);
  view.world = emptyWorld();
  view.frozenAt = null;
  view.frozenWorld = null;
  for (const part of [view.walkers, view.tagViews, view.hand]) part?.reset();
  view.syncShot?.cancel();
  view.frameShot?.cancel();
  dropWipe(view);
}

/** @param {PokeCodeView} view */
export function stepFailed(view, error, source = "step") {
  const { health } = view;
  const streak = (health.streaks.get(source) ?? 0) + 1;
  health.streaks.set(source, streak);
  const now = view.clock.now();
  if (streak === 1) {
    if (now - health.loggedAt >= LOG_GAP_MS) {
      health.loggedAt = now;
      console.error(error);
    }
    note(view, "error", errorOf(error));
  }
  if (streak < REBUILD_AFTER || now - health.rebuiltAt < REBUILD_GAP_MS) return;
  health.rebuiltAt = now;
  health.streaks.clear();
  rebuild(view);
  note(view, "restarted");
  health.onRebuild?.();
}

/** @param {PokeCodeView} view */
export function stepPassed(view, source = "step") {
  view.health.streaks.delete(source);
}

/** @param {PokeCodeView} view */
function shotWatch(view) {
  return { clock: view.clock, replaced: (late) => noteLate(view, late) };
}

/** @param {PokeCodeView} view */
export function viewShot(view) {
  return createOneShot((ms, run) => view.clock.after(ms, run), shotWatch(view));
}

/** @param {PokeCodeView} view */
export function redrawWatch(view, source) {
  return {
    ...shotWatch(view),
    ran: (failed) =>
      failed === null ? stepPassed(view, source) : stepFailed(view, failed.error, source),
  };
}
