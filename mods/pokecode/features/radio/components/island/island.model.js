import { FOLLOW, WINDOWSKIN, familyOfFrame } from "../../../../shared/theme/frame-kinds.js";
import { NO_INSETS } from "../../../../shared/ui/frames/frames.js";
import { INSTANT, makeRect } from "../../../../shared/ui/glass.js";
import { GAME, insetsOf } from "../../../../shared/ui/style-kit.js";
import { MOTION, SIZES } from "../../../../shared/theme/tokens.js";

export const ISLAND_PHASE = Object.freeze({
  closed: "closed",
  opening: "opening",
  open: "open",
  closing: "closing",
});

const { openMs, closeMs, graceMs, intentMs, contentMs } = MOTION.island;
const OPEN_POLICY = Object.freeze({ duration: openMs, easing: "ease-out" });
const CLOSE_POLICY = Object.freeze({ duration: closeMs, easing: "ease-out" });
const CONTENT_POLICY = Object.freeze({ duration: contentMs, easing: "ease-out" });
const UNMOUNT_MS = closeMs + MOTION.fadeFrameMs;

export const islandHeight = (room = NO_INSETS) => {
  const { pad, gap, cover, main, clock } = SIZES.island;
  return 2 * pad + cover + 2 * gap + clock + main + room.top + room.bottom;
};

/** @param {{ style?: any, frame?: any, frames?: Record<string, any> }} options */
export function islandSkin({ style, frame, frames = {} }) {
  const choice = frames.island ?? FOLLOW;
  if (choice === FOLLOW) return { style, frame, family: WINDOWSKIN };
  return { style: GAME, frame: choice, family: familyOfFrame(choice) };
}

export function skinRoom(skin) {
  if (skin === null) return NO_INSETS;
  return insetsOf(skin.style, skin.frame, skin.family);
}

export function pillSkin(look) {
  if ((look.frames?.island ?? FOLLOW) === FOLLOW) return null;
  return islandSkin(look);
}

export function islandRects(pill, free, room = NO_INSETS) {
  const { width: wanted, drop } = SIZES.island;
  const across = room.left + room.right;
  const width = Math.min(
    Math.max(wanted + across, pill.width),
    Math.max(pill.width, free.width - 2 * SIZES.margin)
  );
  const left = Math.max(free.left + SIZES.margin, pill.left + pill.width - width);
  const top = pill.top + pill.height + drop;
  const inner = { width: width - across, height: islandHeight() };
  return {
    collapsed: makeRect(pill.left, top, pill.width, 0),
    expanded: makeRect(left, top, width, islandHeight(room)),
    inner,
  };
}

export function islandAnchor({ collapsed, expanded }) {
  const rightShift = expanded.left + expanded.width - (collapsed.left + collapsed.width);
  const leftShift = collapsed.left - expanded.left;
  return Math.abs(rightShift) <= Math.abs(leftShift) ? "right" : "left";
}

function contentPolicy(phase, reopened) {
  if (phase === ISLAND_PHASE.closing) return CLOSE_POLICY;
  if (reopened) return CONTENT_POLICY;
  return { ...CONTENT_POLICY, delay: MOTION.island.contentDelayMs };
}

export function islandMotion({ phase, reduced, game, reopened = false }) {
  const expanded = phase === ISLAND_PHASE.open;
  if (reduced) return { expanded, resize: INSTANT, fade: INSTANT, content: INSTANT, grows: false };
  const policy = phase === ISLAND_PHASE.closing ? CLOSE_POLICY : OPEN_POLICY;
  const content = contentPolicy(phase, reopened);
  return { expanded, resize: policy, fade: policy, content, grows: !game };
}

export function createIsland({ after, notify, reduced = () => false }) {
  /** @type {Record<string, any>} */
  const state = {
    inside: false,
    focused: false,
    dismissed: false,
    available: false,
    previewing: false,
    phase: ISLAND_PHASE.closed,
    reopened: false,
    grace: null,
    intent: null,
    step: null,
  };

  const cancel = (key) => {
    state[key]?.cancel();
    state[key] = null;
  };

  const arm = (key, ms, run) => {
    cancel(key);
    state[key] = after(ms, () => {
      state[key] = null;
      run();
    });
  };

  const wanted = () =>
    state.available && (state.previewing || (!state.dismissed && (state.inside || state.focused)));
  const mounted = () => state.phase !== ISLAND_PHASE.closed;

  function rise() {
    cancel("step");
    if (reduced() || state.phase === ISLAND_PHASE.closing) {
      state.reopened = state.phase === ISLAND_PHASE.closing;
      state.phase = ISLAND_PHASE.open;
      return;
    }
    state.reopened = false;
    state.phase = ISLAND_PHASE.opening;
    arm("step", MOTION.fadeFrameMs, () => {
      state.phase = ISLAND_PHASE.open;
      notify();
    });
  }

  function fall() {
    cancel("step");
    if (reduced() || !state.available) {
      state.phase = ISLAND_PHASE.closed;
      return;
    }
    state.phase = ISLAND_PHASE.closing;
    arm("step", UNMOUNT_MS, () => {
      state.phase = ISLAND_PHASE.closed;
      notify();
    });
  }

  function settle() {
    const want = wanted();
    if (want && !(state.phase === ISLAND_PHASE.open || state.phase === ISLAND_PHASE.opening))
      rise();
    if (!want && mounted() && state.phase !== ISLAND_PHASE.closing) fall();
  }

  function change(patch, announce) {
    const before = state.phase;
    Object.assign(state, patch);
    settle();
    if (announce && before !== state.phase) notify();
  }

  return {
    hover(on) {
      cancel("grace");
      if (on && (mounted() || state.inside || state.focused)) {
        cancel("intent");
        change({ inside: true }, true);
        return;
      }
      if (on) {
        arm("intent", intentMs, () => change({ inside: true }, true));
        return;
      }
      cancel("intent");
      arm("grace", graceMs, () =>
        change({ inside: false, dismissed: state.focused ? state.dismissed : false }, true)
      );
    },
    sync({ focused, available, previewing = false }) {
      const dismissed = !focused && !state.inside ? false : state.dismissed;
      if (!available) {
        cancel("grace");
        cancel("intent");
      }
      const inside = available ? state.inside : false;
      if (
        focused === state.focused &&
        available === state.available &&
        dismissed === state.dismissed &&
        inside === state.inside &&
        previewing === state.previewing
      )
        return;
      change({ focused, available, dismissed, inside, previewing }, false);
    },
    escape() {
      if (!mounted() || state.phase === ISLAND_PHASE.closing) return false;
      cancel("grace");
      cancel("intent");
      change({ dismissed: state.focused, inside: false }, true);
      return true;
    },
    phase: () => state.phase,
    reopened: () => state.reopened,
    shown: () => mounted(),
    close() {
      cancel("grace");
      cancel("intent");
      cancel("step");
      state.reopened = false;
      state.phase = ISLAND_PHASE.closed;
    },
  };
}
