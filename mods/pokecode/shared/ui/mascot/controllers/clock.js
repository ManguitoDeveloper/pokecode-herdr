import { createClock } from "../../../lib/clock/clock.js";
import { knownMascot } from "../../../lib/harness/mascot-art.js";
import { MASCOT_ART } from "../../../lib/harness/mascots.data.js";
import { MOTION } from "../../../theme/tokens.js";

const SLOT = "mascot";
const STALE_MS = 300;

const keyOf = (mascot, state) => `${knownMascot(mascot)}:${state}`;

const DURATIONS = Object.freeze(
  Object.fromEntries(
    Object.entries(MASCOT_ART).flatMap(([mascot, art]) =>
      Object.entries({ ...art.states, walk: art.walk.ms }).map(([state, ms]) => [
        keyOf(mascot, state),
        ms,
      ])
    )
  )
);

function stepOf(key, at, table) {
  const durations = table[key];
  let rest = at % durations.reduce((sum, ms) => sum + ms, 0);
  for (let index = 0; index < durations.length; index += 1) {
    if (rest < durations[index]) return { frame: index, wait: durations[index] - rest };
    rest -= durations[index];
  }
  return { frame: 0, wait: durations[0] };
}

export function mascotFrameAt(mascot, state, at) {
  return stepOf(keyOf(mascot, state), at, DURATIONS).frame;
}

export function createMascotClock({ clock: base = createClock(), table = DURATIONS } = {}) {
  const views = new Map();
  const wakers = new Map();
  let clock = base;
  let connected = false;
  let shown = null;

  function stalled(view, at) {
    return view.notifiedAt !== null && at - view.notifiedAt >= STALE_MS;
  }

  function dueTimes(at) {
    const times = [];
    for (const view of views.values()) {
      if (stalled(view, at)) continue;
      for (const state of view.frames.keys()) times.push(at + stepOf(state, at, table).wait);
    }
    return times;
  }

  function coalesced(times, at) {
    const first = Math.max(Math.min(...times), at + MOTION.wakeMinMs);
    const window = first + MOTION.coalesceMs;
    return Math.max(first, ...times.filter((time) => time <= window));
  }

  function arm() {
    if (!connected) return;
    const at = clock.now();
    const times = dueTimes(at);
    if (times.length === 0) {
      clock.cancel(SLOT);
      return;
    }
    if (!clock.shown()) {
      clock.wake(at + MOTION.probeMs, tick, SLOT);
      return;
    }
    clock.wake(coalesced(times, at), tick, SLOT);
  }

  function changed(view, at) {
    return [...view.frames].some(([state, frame]) => stepOf(state, at, table).frame !== frame);
  }

  function tick() {
    if (clock.shown()) {
      const at = clock.now();
      for (const [key, view] of views) {
        if (view.notifiedAt !== null || !changed(view, at)) continue;
        view.notifiedAt = at;
        wakers.get(key)?.();
      }
    }
    arm();
  }

  function mark(mascot, state) {
    const key = keyOf(mascot, state);
    const { frame } = stepOf(key, clock.now(), table);
    shown?.set(key, frame);
    return frame;
  }

  function observe(key, build) {
    const outer = shown;
    const frames = new Map();
    shown = frames;
    try {
      return build();
    } finally {
      shown = outer;
      if (frames.size === 0) views.delete(key);
      else views.set(key, { frames, notifiedAt: null });
      arm();
    }
  }

  function attach(key, wake) {
    wakers.set(key, wake);
  }

  function detach(key) {
    wakers.delete(key);
    views.delete(key);
  }

  function connect(next) {
    clock = next;
    connected = true;
    arm();
  }

  function disconnect() {
    clock.cancel(SLOT);
    connected = false;
    clock = base;
    views.clear();
    wakers.clear();
  }

  return { mark, observe, connect, disconnect, attach, detach };
}

export const mascotClock = createMascotClock();
