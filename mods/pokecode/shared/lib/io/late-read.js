import { within } from "../clock/within.js";

export class Unread extends Error {}

const WAITS_MS = [500, 1000, 2000, 4000, 10_000];
const HUNG_MS = 60_000;

/**
 * @param {ReturnType<import("../clock/clock.js").createClock>} clock
 * @param {() => Promise<any>} read
 * @param {{ tries?: number }} [limit]
 */
export function createLateRead(clock, read, { tries = Infinity } = {}) {
  let known = false;
  let value = null;
  let made = 0;
  let failures = 0;
  let due = 0;
  let use = null;

  function found(result) {
    if (known) return;
    known = true;
    value = result;
    use?.(value);
  }

  function failed() {
    due = clock.now() + WAITS_MS[Math.min(failures, WAITS_MS.length - 1)];
    failures += 1;
  }

  function attempt() {
    made += 1;
    due = clock.now() + HUNG_MS;
    const running = read();
    running.then(found, failed);
    return running;
  }

  const first = attempt();

  return {
    first: (ms) => within(clock, ms, first),
    settle(apply) {
      use = apply;
      if (known) apply(value);
      return known;
    },
    retry() {
      if (!known && made < tries && clock.now() >= due) attempt();
    },
  };
}
