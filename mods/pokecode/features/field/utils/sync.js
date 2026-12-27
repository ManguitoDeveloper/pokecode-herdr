import { MOTION } from "../../../shared/theme/tokens.js";

export const SYNC = Object.freeze({
  live: "live",
  bare: "bare",
  snap: "snap",
  resume: "resume",
});

/** @typedef {{ phase: string, due: number | null }} SyncState */

/** @type {SyncState} */
export const LIVE = Object.freeze({ phase: SYNC.live, due: null });

const FRAME_BY_PHASE = Object.freeze({
  [SYNC.live]: Object.freeze({ bare: false, snap: false, resume: false }),
  [SYNC.bare]: Object.freeze({ bare: true, snap: true, resume: false }),
  [SYNC.snap]: Object.freeze({ bare: false, snap: true, resume: false }),
  [SYNC.resume]: Object.freeze({ bare: false, snap: false, resume: true }),
});

/** @returns {SyncState} */
export function begin(now) {
  return { phase: SYNC.bare, due: now + MOTION.syncMs };
}

export function frameOf(state) {
  return FRAME_BY_PHASE[state.phase];
}

/**
 * @param {SyncState} state
 * @returns {SyncState}
 */
export function rendered(state, now) {
  if (state.phase === SYNC.bare) return { phase: SYNC.snap, due: state.due };
  if (state.phase === SYNC.snap && now >= state.due)
    return { phase: SYNC.resume, due: now + MOTION.syncMs };
  if (state.phase === SYNC.resume) return LIVE;
  return state;
}

export function stalled({ due, now, shown, wasShown }) {
  if (!shown) return false;
  if (!wasShown) return true;
  return due !== null && now - due > MOTION.stallMs;
}
