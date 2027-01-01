/** @import { Task } from "gpui-kit" */
import { createClock } from "./clock.js";

export const HEARTBEAT_MS = 1000;

/** @typedef {"pause" | "slow" | "keep" | "own"} HiddenPolicy */

/**
 * @typedef {{ name: string, ms: number, hidden: HiddenPolicy, slowMs?: number,
 *   unfocusedMs?: number, holds?: () => boolean, needed?: () => boolean, quick?: () => boolean,
 *   quickMs?: number, quickUnfocused?: boolean, refresh?: (cx: any) => void }} TimerSpec
 */

/** @typedef {{ spec: TimerSpec, run: (cx: any, ms: number) => void, task: Task | null,
 *   armedMs: number | null, due: number }} Entry */

/** @type {Set<Entry>} */
const registered = new Set();

/** @param {Entry} entry */
const describe = ({ spec, armedMs }) => ({ ...spec, armedMs });

/** @param {TimerSpec} spec */
const hiddenRate = (spec) => {
  if (spec.hidden === "pause") return null;
  return spec.hidden === "slow" ? (spec.slowMs ?? spec.ms) : spec.ms;
};

/** @param {TimerSpec} spec */
const gated = (spec) =>
  spec.hidden === "pause" ||
  spec.hidden === "slow" ||
  (spec.hidden !== "own" && Boolean(spec.unfocusedMs));

export function timerInventory() {
  return [...registered].map(describe);
}

/**
 * @param {ReturnType<typeof createClock>} clock
 * @param {() => boolean} [focused]
 */
export function createTimers(clock, focused = () => true) {
  /** @type {Set<Entry>} */
  const live = new Set();
  /** @type {{ cancel: () => void } | null} */
  let heartbeat = null;
  let away = false;
  /** @type {((cx: any, late: number) => void)[]} */
  const listeners = [];

  /** @param {TimerSpec} spec */
  const wanted = (spec) => {
    if (spec.hidden === "own" || spec.holds?.()) return spec.ms;
    if (spec.needed?.() === false) return null;
    if (!clock.shown()) return hiddenRate(spec);
    const unfocused = Boolean(spec.unfocusedMs) && !focused();
    if (unfocused && !spec.quickUnfocused) return spec.unfocusedMs;
    if (spec.quick?.()) return spec.quickMs ?? spec.ms;
    return unfocused ? spec.unfocusedMs : spec.ms;
  };

  /** @param {Entry} entry */
  const sync = (entry) => {
    const ms = wanted(entry.spec);
    if (ms === entry.armedMs) return ms;
    entry.task?.cancel();
    entry.armedMs = ms;
    entry.due = clock.now() + (ms ?? 0);
    entry.task =
      ms === null
        ? null
        : clock.every(ms, (cx) => {
            if (!live.has(entry)) return;
            entry.due = clock.now() + ms;
            note(cx);
            const rate = sync(entry);
            if (rate === null) return;
            entry.run(cx, rate);
            if (live.has(entry)) sync(entry);
          });
    return ms;
  };

  /** @param {any} cx */
  const note = (cx) => {
    const here = clock.shown() && focused();
    const back = here && away;
    away = !here;
    if (!back) return;
    for (const entry of [...live]) {
      sync(entry);
      entry.spec.refresh?.(cx);
    }
  };

  const repair = () => {
    let worst = 0;
    for (const entry of live) {
      const late = entry.armedMs === null ? 0 : clock.overdue(entry.due, entry.armedMs);
      if (late === 0) continue;
      worst = Math.max(worst, late);
      entry.task?.cancel();
      entry.task = null;
      entry.armedMs = null;
      sync(entry);
    }
    return worst;
  };

  const resume = () => {
    repair();
    for (const entry of live) sync(entry);
  };

  /** @param {any} cx */
  const beatOnce = (cx) => {
    const late = repair();
    resume();
    for (const listen of listeners) listen(cx, late);
  };

  /** @param {Entry} entry */
  const drop = (entry) => {
    entry.task?.cancel();
    live.delete(entry);
    registered.delete(entry);
    if ([...live].some((other) => gated(other.spec))) return;
    const beat = heartbeat;
    heartbeat = null;
    beat?.cancel();
  };

  /**
   * @param {TimerSpec} spec
   * @param {(cx: any, ms: number) => void} run
   */
  const every = (spec, run) => {
    /** @type {Entry} */
    const entry = { spec, run, task: null, armedMs: null, due: 0 };
    live.add(entry);
    registered.add(entry);
    sync(entry);
    if (heartbeat === null && gated(spec))
      heartbeat = every({ name: "heartbeat", ms: HEARTBEAT_MS, hidden: "keep" }, beatOnce);
    return { cancel: () => drop(entry) };
  };

  const close = () => {
    for (const entry of [...live]) drop(entry);
  };

  return {
    every,
    after: clock.after,
    resume,
    repair,
    /** @param {(cx: any, late: number) => void} listen */
    onBeat: (listen) => {
      listeners.push(listen);
    },
    close,
    inventory: () => [...live].map(describe),
  };
}

/**
 * @param {ReturnType<typeof createClock>} clock
 * @param {() => ({ active?: boolean } | null | undefined)} window
 */
export function createWindowTimers(clock, window) {
  return createTimers(clock, () => window()?.active !== false);
}

/**
 * @param {any} cx
 * @param {() => ({ active?: boolean, visible?: boolean } | null | undefined)} window
 */
export function createViewTimers(cx, window) {
  const clock = createClock({
    after: (ms, run) => cx.timer.after(ms, run),
    every: (ms, run) => cx.timer.every(ms, run),
    visible: () => window()?.visible,
  });
  return createWindowTimers(clock, window);
}
