/** @import PokeCodeView from "../view.js" */
import { createOneShot } from "../../../shared/lib/clock/one-shot.js";
import { TimedOut } from "../../../shared/lib/clock/within.js";

const WAITS_MS = [500, 1000, 2000, 4000, 10_000];

/**
 * @param {PokeCodeView} view
 * @param {{
 *   run: (failures: number, cx: any, current: () => boolean) => Promise<boolean>,
 *   failed: (thrown: { error: unknown } | null) => void,
 *   done?: (cx: any) => void,
 *   again: (cx: any) => void,
 *   final?: () => boolean,
 *   limitMs?: number | null,
 * }} work
 */
export function createRetriedLoad(view, work) {
  const { run, failed, done = (_cx) => {}, again, final = () => false, limitMs = null } = work;
  const shot = createOneShot(view.clock.after, { clock: view.clock });
  let failures = 0;
  let readyAt = 0;
  let loading = false;
  let over = false;
  let stall = null;
  let generation = 0;

  function bounded(running) {
    if (limitMs === null) return running;
    return new Promise((resolve, reject) => {
      const give = () => {
        generation += 1;
        reject(new TimedOut());
      };
      stall = { due: view.clock.now() + limitMs, give };
      running.then(resolve, reject);
    });
  }

  function giveUpStalled() {
    if (!loading || stall === null || view.clock.overdue(stall.due) === 0) return;
    stall.give();
    stall = null;
  }

  async function attempt(cx) {
    if (loading || over) return false;
    loading = true;
    let thrown = null;
    const mine = ++generation;
    const current = () => mine === generation;
    const ready = await bounded(run(failures, cx, current)).catch((error) => {
      thrown = { error };
      return false;
    });
    loading = false;
    stall = null;
    if (over) return false;
    over = ready || final();
    if (ready) {
      done(cx);
      return true;
    }
    failed(thrown);
    if (over) return false;
    readyAt = view.clock.now() + WAITS_MS[Math.min(failures, WAITS_MS.length - 1)];
    failures += 1;
    retry();
    return false;
  }

  async function retried(cx) {
    if (await attempt(cx)) again(cx);
  }

  function retry() {
    if (over) return;
    giveUpStalled();
    if (loading || failures === 0 || !view.clock.shown()) return;
    shot.queue(
      (cx) => {
        if (view.clock.shown()) cx.spawn(retried);
      },
      Math.max(0, readyAt - view.clock.now())
    );
  }

  function stop() {
    over = true;
    generation += 1;
    shot.cancel();
  }

  return { start: attempt, retry, stop };
}
