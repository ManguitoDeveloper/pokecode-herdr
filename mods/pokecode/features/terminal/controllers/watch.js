export const CADENCE = Object.freeze({
  busyMs: 250,
  calmMs: 600,
  idleMs: 1500,
  failedMs: 3000,
  calmAfterMs: 3000,
  idleAfterMs: 20000,
});

export function nextDelay({ now, changedAt, failed }) {
  if (failed) return CADENCE.failedMs;
  const quiet = now - changedAt;
  if (quiet >= CADENCE.idleAfterMs) return CADENCE.idleMs;
  if (quiet >= CADENCE.calmAfterMs) return CADENCE.calmMs;
  return CADENCE.busyMs;
}

function sameWatch(current, address, lines) {
  return current !== null && current.address === address && current.lines === lines;
}

/** @param {{ observed?: (...args: any[]) => any, [key: string]: any }} options */
export function createScreenWatch({ cx, read, now = Date.now, observed = () => {} }) {
  let watch = null;

  function arm(current, ms) {
    current.timer?.cancel();
    current.timer = cx.timer.after(ms, (task) => pull(current, task ?? cx));
  }

  async function pull(current, task) {
    if (watch !== current || current.busy) return;
    current.busy = true;
    try {
      const text = await read(current.address, current.lines);
      if (watch !== current) return;
      const fresh = text !== current.text || current.failure !== null;
      if (text !== current.text) current.changedAt = now();
      current.text = text;
      current.failure = null;
      observed(current.address, text);
      if (fresh) task.notify();
    } catch (error) {
      if (watch !== current) return;
      current.failure = String(error?.message ?? error);
      observed(current.address, null);
      task.notify();
    } finally {
      current.busy = false;
    }
    if (watch !== current) return;
    const delay = current.again
      ? 0
      : nextDelay({ now: now(), changedAt: current.changedAt, failed: current.failure !== null });
    current.again = false;
    arm(current, delay);
  }

  function stop() {
    watch?.timer?.cancel();
    watch = null;
  }

  function start({ address, lines }) {
    if (sameWatch(watch, address, lines)) return;
    const kept = watch !== null && watch.address === address ? watch.text : null;
    stop();
    const current = {
      address,
      lines,
      text: kept,
      failure: null,
      changedAt: now(),
      busy: false,
      again: false,
      timer: null,
    };
    watch = current;
    arm(current, 0);
  }

  function poke() {
    if (watch === null) return;
    if (watch.busy) {
      watch.again = true;
      return;
    }
    arm(watch, 0);
  }

  return {
    start,
    stop,
    poke,
    active: () => watch !== null,
    text: () => watch?.text ?? null,
    failure: () => watch?.failure ?? null,
    address: () => watch?.address ?? null,
  };
}
