import { MOTION } from "../../shared/theme/tokens.js";

export const CLOSE_MS = MOTION.wipeCloseMs;
export const OPEN_MS = MOTION.wipeOpenMs;
export const CLOSE = { duration: CLOSE_MS, easing: "ease-in" };
export const OPEN = { duration: OPEN_MS, easing: "ease-out" };
const POLICY_BY_PHASE = { closing: CLOSE, opening: OPEN, idle: OPEN };

export function shownTab(spaces) {
  const space = spaces.find((item) => item.active);
  return space?.tabs.find((tab) => tab.active)?.id ?? null;
}

export function shouldWipe(shown, wanted, reduced = false) {
  return !reduced && shown !== null && wanted !== null && shown !== wanted;
}

export function phase(wipe, now) {
  if (wipe === null) return "idle";
  if (wipe.opened === null) return "closing";
  return now - wipe.opened < OPEN_MS ? "opening" : "idle";
}

/** @param {ReturnType<import("../../shared/lib/clock/clock.js").createClock>} clock */
export function swapLate(wipe, clock) {
  return wipe?.opened === null ? clock.overdue(wipe.at + CLOSE_MS) : 0;
}

export function begin(wipe, now) {
  if (phase(wipe, now) === "closing") return wipe;
  return { at: now, opened: null };
}

export function open(wipe, at, now) {
  if (wipe === null || wipe.at !== at || wipe.opened !== null) return wipe;
  return { ...wipe, opened: now };
}

export function settled(wipe, now) {
  return wipe !== null && phase(wipe, now) === "idle" ? null : wipe;
}

export function policy(name) {
  return POLICY_BY_PHASE[name];
}
