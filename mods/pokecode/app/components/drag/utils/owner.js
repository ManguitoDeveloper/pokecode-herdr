export const OWNER = Object.freeze({ window: "window", map: "map", none: "none" });

export function ownerOfPress({ point, covered, rowBottom }) {
  if (!point) return OWNER.map;
  if (covered) return OWNER.none;
  if (point.y < rowBottom) return OWNER.window;
  return OWNER.map;
}
