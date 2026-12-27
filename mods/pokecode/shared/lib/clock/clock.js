/** @import { Timer } from "gpui-kit" */

const MAIN = "main";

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

  const cancel = (slot = MAIN) => {
    armed.get(slot)?.task.cancel();
    armed.delete(slot);
  };

  const wake = (at, run, slot = MAIN) => {
    const held = armed.get(slot);
    if (at === null || (held !== undefined && held.at <= at)) return;
    cancel(slot);
    const entry = {
      at,
      task: after(Math.max(1, at - now()), (cx) => {
        if (armed.get(slot) === entry) armed.delete(slot);
        run(cx);
      }),
    };
    armed.set(slot, entry);
  };

  return {
    now,
    wake,
    cancel,
    after: (ms, run) => after(ms, run),
    every: (ms, run) => every(ms, run),
    shown: () => visible() !== false,
  };
}
