export const HOME_ZOOM = 1;
export const LEVELS = [0.5, 0.75, 1, 1.5, 2, 3];
const WHEEL_STEP_PX = 80;
export const PINCH_IDLE = { active: false };
export const WHEEL_IDLE = { sum: 0 };
const EPSILON = 1e-9;
export const LEVEL_LABELS = Object.freeze({
  0.5: "½×",
  0.75: "¾×",
  1: "1×",
  1.5: "1½×",
  2: "2×",
  3: "3×",
});
const MIN_LEVEL = LEVELS[0];
const MAX_LEVEL = LEVELS[LEVELS.length - 1];

export function createCamera(zoom = HOME_ZOOM) {
  return { x: 0, y: 0, zoom, follow: null };
}

export function toScreen(camera, view, point) {
  return {
    x: view.x + (point.x - camera.x) * camera.zoom,
    y: view.y + (point.y - camera.y) * camera.zoom,
  };
}

export function toField(camera, view, point) {
  return {
    x: camera.x + (point.x - view.x) / camera.zoom,
    y: camera.y + (point.y - view.y) / camera.zoom,
  };
}

export function clamp(camera, view, field) {
  const spanX = field.width - view.width / camera.zoom;
  const spanY = field.height - view.height / camera.zoom;
  return {
    ...camera,
    x: spanX < 0 ? spanX / 2 : Math.min(Math.max(camera.x, 0), spanX),
    y: spanY < 0 ? spanY / 2 : Math.min(Math.max(camera.y, 0), spanY),
  };
}

export function pan(camera, dx, dy) {
  return {
    ...camera,
    x: camera.x + dx / camera.zoom,
    y: camera.y + dy / camera.zoom,
    follow: null,
  };
}

export function zoomAround(camera, view, level, anchor, point) {
  return {
    ...camera,
    zoom: level,
    x: anchor.x - (point.x - view.x) / level,
    y: anchor.y - (point.y - view.y) / level,
  };
}

export function zoomAt(camera, view, level, point) {
  return zoomAround(camera, view, level, toField(camera, view, point), point);
}

export function track(camera, view, target) {
  return {
    ...camera,
    x: target.x - view.width / (2 * camera.zoom),
    y: target.y - view.height / (2 * camera.zoom),
  };
}

function frame(start, size, span, zoom) {
  if (size * zoom > span) return start;
  return start + size / 2 - span / (2 * zoom);
}

export function home(camera, view, rect) {
  return {
    ...camera,
    x: frame(rect.x, rect.w, view.width, camera.zoom),
    y: frame(rect.y, rect.h, view.height, camera.zoom),
    follow: null,
  };
}

export function rehome(camera, view, rect, homed) {
  if (!homed) return camera;
  return home(camera, view, rect);
}

export function nearestLevel(z) {
  let best = LEVELS[0];
  for (const level of LEVELS) {
    if (Math.abs(level - z) < Math.abs(best - z) - EPSILON) best = level;
  }
  return best;
}

export function stepLevel(z, direction) {
  const sign = Math.sign(direction);
  if (sign === 0) return nearestLevel(z);
  if (sign > 0) return LEVELS.find((level) => level > z + EPSILON) ?? MAX_LEVEL;
  return [...LEVELS].reverse().find((level) => level < z - EPSILON) ?? MIN_LEVEL;
}

export function pinchZoom(state, delta, phase, z) {
  if (phase === "started") return { state: { active: true }, zoom: z, snap: null };
  if (phase === "ended" || phase === "cancelled")
    return { state: PINCH_IDLE, zoom: z, snap: nearestLevel(z) };
  const zoom = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, z * (1 + delta)));
  return { state: { active: true }, zoom, snap: null };
}

export function wheelZoom(event, z, state = WHEEL_IDLE) {
  const lines = event.delta_lines;
  if (lines) {
    const step = Math.sign(lines.y);
    if (step === 0) return null;
    return { state: WHEEL_IDLE, step, zoom: stepLevel(z, step) };
  }
  if (!event.modifiers?.platform) return null;
  if (event.touch_phase === "ended" || event.touch_phase === "cancelled")
    return { state: WHEEL_IDLE, step: 0, zoom: z };
  const sum = state.sum + event.delta.y;
  if (Math.abs(sum) < WHEEL_STEP_PX) return { state: { sum }, step: 0, zoom: z };
  const step = Math.sign(sum);
  return { state: WHEEL_IDLE, step, zoom: stepLevel(z, step) };
}

export function levelLabel(z) {
  return LEVEL_LABELS[nearestLevel(z)];
}

export function glide(from, to, elapsed, ms) {
  if (!(ms > 0) || elapsed >= ms) return { zoom: to, done: true };
  const t = Math.max(0, elapsed / ms);
  return { zoom: from * (to / from) ** (1 - (1 - t) ** 3), done: false };
}

export function assetFactor(z) {
  if (z <= 0.5) return "half";
  if (z <= 1) return "full";
  if (z <= 2) return 2;
  return 3;
}
