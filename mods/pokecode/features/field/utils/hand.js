import { contains, nearestWalkable } from "../field.js";

const DOUBLE_MS = 400;
const SLOP = 4;
export const LEAVE_MS = 120;
export const STILL_MS = { field: 800, pan: 400, actor: 1500, carry: 1500 };
const MODE_POSE = { field: "hold", pan: "hold", actor: "reach" };
const HOLDS = new Set(["actor", "carry"]);
const IDLE = "idle";

export function crossed(from, to) {
  return Math.hypot(to.x - from.x, to.y - from.y) >= SLOP;
}

export function isDouble(last, id, now) {
  return last !== null && last.id === id && now - last.at < DOUBLE_MS;
}

export function inside(view, point) {
  return (
    point.x >= view.x &&
    point.y >= view.y &&
    point.x < view.x + view.width &&
    point.y < view.y + view.height
  );
}

export function stale(mode, lastAt, now, left) {
  const limit = STILL_MS[mode];
  if (limit === undefined) return false;
  if (HOLDS.has(mode) && !left) return false;
  return now - lastAt > limit;
}

export function stranded(mode, leftAt, now) {
  return mode !== "idle" && leftAt !== null && now - leftAt >= LEAVE_MS;
}

export function outside(size, point) {
  if (!size || !point) return false;
  return !inside({ x: 0, y: 0, width: size.width, height: size.height }, point);
}

export function landing(mask, point) {
  if (point === null || !contains(mask, point)) return null;
  return nearestWalkable(mask, point);
}

export function handPoses(manifest) {
  const poses = manifest?.hand?.poses;
  if (!poses || Array.isArray(poses)) return null;
  return poses;
}

function wanted({ mode, grabbedFor, droppedFor, petting, pointing }, poses) {
  if (mode === "carry") return grabbedFor < (poses.grab?.ms ?? 0) ? "grab" : "hold";
  if (MODE_POSE[mode]) return MODE_POSE[mode];
  if (droppedFor !== null && droppedFor < (poses.drop?.ms ?? 0)) return "drop";
  if (petting) return "pet";
  if (pointing) return "point";
  return IDLE;
}

export function handPose(state, poses) {
  const name = wanted(state, poses);
  return poses[name] ? name : IDLE;
}

export function keepHovered(over, rendered) {
  const kept = new Set([...over].filter((id) => rendered.has(id)));
  return kept.size === over.size ? over : kept;
}

const PRESSES = { "press-field": "field", "press-actor": "actor" };
const MOVES = { field: "pan", actor: "carry" };

export function reduce(mode, event) {
  if (PRESSES[event]) return PRESSES[event];
  if (event === "moved-far") return MOVES[mode] ?? mode;
  return "idle";
}
