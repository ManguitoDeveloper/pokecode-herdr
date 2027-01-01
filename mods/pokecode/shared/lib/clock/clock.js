/** @import { Timer } from "gpui-kit" */

const MAIN = "main";
const LATE_MS = 2000;
const LATE_BEATS = 3;

/** @returns {never} */
function noTimerHost() {
  throw new Error("clock has no timer host");
}

/**
 * @param {{
 *   wall?: () => number,
 *   after?: Timer["after"],
 *   every?: Timer["every"],
 *   visible?: () => boolean | undefined,
 * }} [host]
 */
export function createClock({
  wall = () => Date.now(),
  after = noTimerHost,
  every = noTimerHost,
  visible = () => true,
} = {}) {
  let last = 0;
  const armed = new Map();

  const now = () => {
    last = Math.max(last, wall());
    return last;
  };

  const shown = () => visible() !== false;

  const overdue = (due, every = 0) => {
    const late = now() - due;
    return late > Math.max(LATE_MS, LATE_BEATS * every) && shown() ? late : 0;
  };

  const late = (slot = MAIN) => {
    const held = armed.get(slot);
    return held === undefined ? 0 : overdue(held.due);
  };

  const cancel = (slot = MAIN) => {
    armed.get(slot)?.task.cancel();
    armed.delete(slot);
  };

  const wake = (at, run, slot = MAIN) => {
    const held = armed.get(slot);
    if (at === null || (held !== undefined && held.at <= at && !late(slot))) return;
    cancel(slot);
    const wait = Math.max(1, at - now());
    const entry = {
      at,
      due: now() + wait,
      task: after(wait, (cx) => {
        if (armed.get(slot) !== entry) return;
        armed.delete(slot);
        run(cx);
      }),
    };
    armed.set(slot, entry);
  };

  return {
    now,
    wake,
    cancel,
    overdue,
    late,
    after: (ms, run) => after(ms, run),
    every: (ms, run) => every(ms, run),
    shown,
  };
}
