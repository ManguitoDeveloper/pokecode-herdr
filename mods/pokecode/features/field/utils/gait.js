import { MOTION } from "../../../shared/theme/tokens.js";

const { creatureStride, trainerStride, creatureCycleMs, trainerCycleMs, speeds } = MOTION.gait;

export function snapSpeed(raw) {
  return speeds.reduce((best, speed) =>
    Math.abs(speed - raw) < Math.abs(best - raw) ? speed : best
  );
}

export function speedOf({ stride, cycleMs }) {
  return snapSpeed((stride * 1000) / cycleMs);
}

export function creatureSpeed(walk) {
  return speedOf({ stride: creatureStride, cycleMs: walk?.ms ?? creatureCycleMs });
}

export function trainerSpeed(walk) {
  return speedOf({ stride: trainerStride, cycleMs: walk?.ms ?? trainerCycleMs });
}

function walkOf(actor, manifest, kinds) {
  if (actor.key !== undefined)
    return { stride: trainerStride, cycle: trainerCycleMs, walk: manifest?.trainer?.walk };
  return { stride: creatureStride, cycle: creatureCycleMs, walk: kinds?.[actor.kind]?.walk };
}

export function gaitOf(actor, manifest, kinds) {
  const { stride, cycle, walk } = walkOf(actor, manifest, kinds);
  const ms = walk?.ms ?? cycle;
  const snapped = speedOf({ stride, cycleMs: ms });
  return { snapped, error: (snapped * ms) / 1000 / stride - 1, ms, frames: walk?.frames ?? 0 };
}
