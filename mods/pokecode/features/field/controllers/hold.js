import { APPEAR_MS, place, walking, where } from "../utils/bodies.js";
import { halt } from "../utils/stroll.js";
import { stopFollower } from "../utils/follower.js";
import { shiftHerd } from "./world.js";

function stopCreature(creature, now) {
  if (!walking(creature, now)) return false;
  creature.legs.unshift(creature.leg.to);
  place(creature, where(creature, now), "halt");
  creature.leg = null;
  creature.halted = true;
  return true;
}

function showEmerging(creature, now) {
  if (creature.mode !== "emerging") return false;
  creature.opacity = 1;
  creature.since = now - APPEAR_MS;
  return true;
}

function landEffects(creature, now) {
  const lifted = now < creature.hopUntil || now < creature.petUntil;
  creature.hopUntil = 0;
  creature.petUntil = 0;
  return lifted;
}

function stopTrainer(trainer, now) {
  if (!walking(trainer, now) && trainer.legs.length === 0) return false;
  halt(trainer, { now }, now);
  return true;
}

export function haltHerd(herd, now) {
  let changed = false;
  for (const creature of herd.creatures.values()) {
    if (stopCreature(creature, now)) changed = true;
    if (landEffects(creature, now)) changed = true;
    if (showEmerging(creature, now)) changed = true;
  }
  for (const trainer of herd.trainers.values()) {
    if (stopTrainer(trainer, now)) changed = true;
  }
  for (const follower of herd.followers.values()) {
    follower.heldAt = now;
    if (stopFollower(follower, herd.trainers.get(follower.lead), now)) changed = true;
  }
  return changed;
}

export function wakeHerd(herd, gap) {
  shiftHerd(herd, gap);
  for (const creature of herd.creatures.values()) creature.halted = false;
}
