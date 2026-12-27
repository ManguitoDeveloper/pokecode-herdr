/** @import { createTimers } from "../../../shared/lib/clock/timers.js" */
export const PULSE_MS = 1000;

/**
 * @param {{ due: () => boolean, fire: (cx: any) => void,
 *   timers: ReturnType<typeof createTimers> }} hooks
 */
export function createPulse({ due, fire, timers }) {
  /** @type {{ cancel: () => void } | null} */
  let task = null;

  function beat(cx) {
    if (due()) {
      fire(cx);
      return;
    }
    task?.cancel();
    task = null;
  }

  return {
    ensure() {
      if (task !== null || !due()) return;
      task = timers.every(
        { name: "chat.pulse", ms: PULSE_MS, hidden: "pause", refresh: beat },
        beat
      );
    },
    armed: () => task !== null,
  };
}
