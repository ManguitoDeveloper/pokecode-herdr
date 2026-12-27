import { cardRect } from "../../../shared/ui/composer-box.js";
import { pointIn } from "../../pokecode/pokecode.model.js";

export const DRAG_START = 4;
export const DRAG_STALE_MS = 30000;
export const PHASE = Object.freeze({ idle: "idle", armed: "armed", active: "active" });
export const ZONE = Object.freeze({ chat: "chat", composer: "composer" });

export function idleDrag() {
  return {
    phase: PHASE.idle,
    refs: [],
    from: null,
    point: null,
    local: null,
    zone: null,
    touched: 0,
  };
}

function finite(point) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.y);
}

export function armDrag(refs, point, now = 0) {
  if (!Array.isArray(refs) || refs.length === 0 || !finite(point)) return idleDrag();
  return { phase: PHASE.armed, refs, from: point, point, local: null, zone: null, touched: now };
}

export function isStale(state, now, limit = DRAG_STALE_MS) {
  return state.phase !== PHASE.idle && now - state.touched > limit;
}

export function beyond(from, point, threshold = DRAG_START) {
  return Math.hypot(point.x - from.x, point.y - from.y) >= threshold;
}

export function dropTargets({ open, rect, composed = false, card = null, footer = 0 }) {
  if (open !== true || !rect || rect.width <= 0 || rect.height <= 0)
    return { chat: null, composer: null };
  if (!composed) return { chat: rect, composer: null };
  return { chat: rect, composer: cardRect(rect, { card, footer }) };
}

export function zoneAt(point, targets) {
  if (pointIn(targets.composer, point)) return ZONE.composer;
  if (pointIn(targets.chat, point)) return ZONE.chat;
  return null;
}

export function moveDrag(state, { position, local }, targets, now = 0) {
  if (state.phase === PHASE.idle || !finite(position) || !finite(local)) return state;
  if (state.phase === PHASE.armed && !beyond(state.from, position)) return state;
  return {
    ...state,
    phase: PHASE.active,
    point: position,
    local,
    zone: zoneAt(local, targets),
    touched: now,
  };
}

export function releaseDrag(state, local, targets) {
  if (state.phase === PHASE.idle) return { state, drop: null, moved: false };
  const moved = state.phase === PHASE.active;
  const zone = zoneAt(local, targets);
  if (!moved || zone === null) return { state: idleDrag(), drop: null, moved };
  return { state: idleDrag(), drop: { zone, refs: state.refs }, moved };
}

export function holdsPress(state) {
  return state.phase !== PHASE.idle;
}
