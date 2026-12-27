import { MOTION } from "../../../../../shared/theme/tokens.js";
import { debugId } from "../debug.model.js";

export const RING_MS = 1000;
const JUMP_PX = 1;
const ACTOR_SETS = [
  ["creature", "creatures"],
  ["trainer", "trainers"],
];

function placeless(actor, now) {
  if (actor.held === true) return false;
  return now - (actor.droppedAt ?? 0) >= MOTION.dropGlide.duration;
}

function jumped(prev, actor, now) {
  if (prev === undefined || actor.leg !== null || !placeless(actor, now)) return false;
  const expected = prev.leg === null ? prev.pos : prev.leg.to;
  return Math.hypot(expected.x - actor.pos.x, expected.y - actor.pos.y) > JUMP_PX;
}

export function createWatch() {
  let last = new Map();
  const rings = new Map();
  return {
    note(herd, now) {
      const seen = new Map();
      for (const [kind, set] of ACTOR_SETS) {
        for (const [key, actor] of herd[set]) {
          const id = debugId(kind, key);
          if (jumped(last.get(id), actor, now)) rings.set(id, now + RING_MS);
          seen.set(id, { pos: actor.pos, leg: actor.leg });
        }
      }
      last = seen;
      for (const [id, until] of rings) if (until <= now) rings.delete(id);
      return new Set(rings.keys());
    },
  };
}
