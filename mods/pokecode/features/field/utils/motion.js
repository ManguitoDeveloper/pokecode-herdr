import { INSTANT } from "../../../shared/ui/glass.js";
import { MOTION } from "../../../shared/theme/tokens.js";

const SEGMENTS = new WeakMap();

export function segmentOf(leg, now, fresh) {
  const kept = SEGMENTS.get(leg);
  if (kept !== undefined && !fresh) return kept;
  const segment = Object.freeze({ duration: Math.max(1, leg.end - now), easing: "linear" });
  SEGMENTS.set(leg, segment);
  return segment;
}

export function actorPolicy(s, creature) {
  const leg = creature.leg;
  if (creature.held || s.bare) return null;
  if (s.snap || s.reduced) return INSTANT;
  if (!leg && s.now - creature.droppedAt < MOTION.dropGlide.duration) return MOTION.dropGlide;
  if (!leg) return INSTANT;
  return segmentOf(leg, s.now, s.resume);
}

export function followPolicy(s) {
  const followed = s.camera.follow ? s.herd.creatures.get(s.camera.follow) : undefined;
  if (!followed) return INSTANT;
  if (followed.leg && s.now < followed.leg.end) return actorPolicy(s, followed);
  return MOTION.restGlide;
}

export function legEnd(creature, policy) {
  if (!creature.leg || policy === null || policy === INSTANT) return null;
  return creature.leg.end;
}

function presentAt({ trail, left, top, legEnd }, now) {
  const done = Math.min(1, Math.max(0, (now - trail.start) / (legEnd - trail.start)));
  return {
    left: Math.round(trail.left + (left - trail.left) * done),
    top: Math.round(trail.top + (top - trail.top) * done),
  };
}

export function retimed(item, glides, now, key) {
  if (item.legEnd === undefined) return item;
  const kept = glides.get(key);
  if (item.legEnd === null || item.policy === null) {
    glides.set(key, { end: null });
    return item;
  }
  if (kept === undefined && item.trail) {
    glides.set(key, { end: item.legEnd, primed: true });
    return { ...item, ...presentAt(item, now), policy: INSTANT };
  }
  const same =
    kept !== undefined &&
    !kept.primed &&
    kept.end === item.legEnd &&
    kept.left === item.left &&
    kept.top === item.top;
  if (same) return { ...item, policy: kept.policy };
  const policy = Object.freeze({ duration: Math.max(1, item.legEnd - now), easing: "linear" });
  glides.set(key, { end: item.legEnd, left: item.left, top: item.top, policy });
  return { ...item, policy };
}
