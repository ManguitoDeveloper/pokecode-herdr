import { makeRect, overlaps } from "../../../shared/ui/glass.js";
import { textWidth } from "../hud.model.js";
import { MOTION, SIZES, TYPE } from "../../../shared/theme/tokens.js";

const TOAST_PHASE = Object.freeze({
  hidden: "hidden",
  entering: "entering",
  shown: "shown",
  leaving: "leaving",
});

export function createZoomToast({ after, notify, now = Date.now, reduced = () => false }) {
  const { holdMs, fadeMs } = MOTION.zoomToast;
  /** @type {Record<string, any>} */
  const state = { text: "", phase: TOAST_PHASE.hidden, until: 0, timer: null };

  function clear() {
    state.timer?.cancel();
    state.timer = null;
  }

  function arm(ms, run) {
    clear();
    state.timer = after(ms, () => {
      state.timer = null;
      run();
    });
  }

  function hide() {
    clear();
    state.phase = TOAST_PHASE.hidden;
    notify();
  }

  function expire() {
    const left = state.until - now();
    if (left > 0) return arm(left, expire);
    if (reduced()) return hide();
    state.phase = TOAST_PHASE.leaving;
    notify();
    return arm(fadeMs, hide);
  }

  function show() {
    state.phase = TOAST_PHASE.shown;
    arm(Math.max(0, state.until - now()), expire);
    notify();
  }

  return {
    note(text) {
      const changed = text !== state.text;
      state.text = text;
      state.until = now() + holdMs;
      if (state.phase === TOAST_PHASE.leaving) return show();
      if (state.phase === TOAST_PHASE.entering) return;
      if (state.phase === TOAST_PHASE.shown) {
        if (changed) notify();
        return;
      }
      if (reduced()) return show();
      state.phase = TOAST_PHASE.entering;
      notify();
      return arm(MOTION.fadeFrameMs, show);
    },
    view() {
      if (state.phase === TOAST_PHASE.hidden) return null;
      const lit = state.phase === TOAST_PHASE.shown;
      return { text: state.text, opacity: lit ? 1 : 0 };
    },
    close() {
      clear();
      state.phase = TOAST_PHASE.hidden;
    },
  };
}

export function toastWidth(text) {
  return textWidth(text, TYPE.pixel.hud) + 2 * SIZES.zoomToast.padX;
}

export function placeToast(rects, text, covered = []) {
  const { height, gap } = SIZES.zoomToast;
  const { free, usageCard } = rects;
  const width = toastWidth(text);
  const right = free.left + free.width - SIZES.margin;
  const left = right - width;
  if (left < free.left + SIZES.margin) return null;
  const floor = usageCard.height > 0 ? usageCard.top - gap : free.top + free.height - SIZES.margin;
  const rect = makeRect(left, floor - height, width, height);
  if (covered.some((block) => overlaps(rect, block))) return null;
  return rect;
}
