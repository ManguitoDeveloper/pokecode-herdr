export class TimedOut extends Error {}

const waiting = new Set();

/**
 * @param {ReturnType<import("./clock.js").createClock>} clock
 * @param {number} ms
 * @param {Promise<any>} work
 */
export function within(clock, ms, work) {
  return new Promise((resolve, reject) => {
    const entry = { clock, due: clock.now() + ms, give: () => {} };
    const timer = clock.after(ms, () => entry.give());
    const end = (settle, value) => {
      waiting.delete(entry);
      timer?.cancel?.();
      settle(value);
    };
    entry.give = () => end(reject, new TimedOut());
    waiting.add(entry);
    work.then(
      (value) => end(resolve, value),
      (error) => end(reject, error)
    );
  });
}

/** @param {ReturnType<import("./clock.js").createClock>} clock */
export function giveUpOverdue(clock) {
  for (const entry of [...waiting])
    if (entry.clock === clock && clock.overdue(entry.due) > 0) entry.give();
}
