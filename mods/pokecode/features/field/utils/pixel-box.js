const EDGE_EPSILON = 1e-6;

export function snap(value) {
  return Math.round(value + EDGE_EPSILON);
}

export function snapOffset(offset) {
  return { x: snap(offset.x), y: snap(offset.y) };
}

export function snapSize(value, zoom) {
  return snap(value * zoom);
}

export function fieldBox(zoom, x, y, w, h) {
  const left = snap(x * zoom);
  const top = snap(y * zoom);
  return { left, top, width: snap((x + w) * zoom) - left, height: snap((y + h) * zoom) - top };
}
