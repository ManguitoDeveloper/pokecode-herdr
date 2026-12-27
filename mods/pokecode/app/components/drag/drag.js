import {
  PHASE,
  armDrag,
  dropTargets,
  idleDrag,
  isStale,
  moveDrag,
  releaseDrag,
} from "./drag.model.js";

export const CLICK_GUARD_MS = 300;

export function createDragHub({ chat, drop, changed, now = Date.now }) {
  /** @type {Record<string, any>} */
  let state = idleDrag();
  let endedAt = -Infinity;

  function targets() {
    return dropTargets(chat());
  }

  function settle(next) {
    state = next;
    changed(state);
  }

  function cancel() {
    const wasActive = state.phase === PHASE.active;
    state = idleDrag();
    if (wasActive) changed(state);
    return wasActive;
  }

  return {
    state: () => state,
    targets,
    press(refs, point) {
      state = armDrag(refs, point, now());
    },
    move(event) {
      const next = moveDrag(state, event, targets(), now());
      if (next === state) return false;
      settle(next);
      return true;
    },
    release(local) {
      const outcome = releaseDrag(state, local, targets());
      const wasActive = state.phase === PHASE.active;
      if (outcome.moved) endedAt = now();
      state = outcome.state;
      if (outcome.drop !== null) drop(outcome.drop);
      if (wasActive) changed(state);
      return outcome.moved;
    },
    cancel,
    dragged() {
      return state.phase === PHASE.active || now() - endedAt < CLICK_GUARD_MS;
    },
    sweep() {
      if (isStale(state, now())) cancel();
    },
  };
}
