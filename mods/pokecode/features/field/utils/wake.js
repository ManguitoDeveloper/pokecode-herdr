import { MOTION } from "../../../shared/theme/tokens.js";
import { BUBBLE_FADE_MS } from "./callout.js";
import { APPEAR_MS, footY, walking, where } from "./bodies.js";
import { coverTimes } from "./cover.js";
import { flipTimes, lineId, walkersOf } from "./order.js";
import { talkOf } from "./talk.js";

const SECOND = 1000;

function due(times, at, now) {
  if (typeof at === "number" && at > now) times.push(at);
}

function creatureTimes(creature, now, times) {
  if (walking(creature, now)) due(times, creature.leg.end, now);
  due(times, creature.beat?.until, now);
  due(times, creature.hopUntil, now);
  due(times, creature.petUntil, now);
  if (creature.mode === "emerging") due(times, creature.since + APPEAR_MS, now);
  if (creature.mode === "fading") due(times, creature.goneAt, now);
}

function trainerTimes(trainer, now, times) {
  if (walking(trainer, now)) due(times, trainer.leg.end, now);
  due(times, trainer.turnUntil, now);
  due(times, trainer.nextAt, now);
}

/**
 * @param {{ herd: any, bubbles: Map<string, any>, says: Map<string, any>, clocked: boolean, now: number }} state
 * @returns {number[]}
 */
export function eventTimes({ herd, bubbles, says, clocked, now }) {
  const times = [];
  for (const creature of herd.creatures.values()) creatureTimes(creature, now, times);
  for (const trainer of herd.trainers.values()) trainerTimes(trainer, now, times);
  for (const follower of herd.followers.values()) {
    if (walking(follower, now)) due(times, follower.leg.end, now);
    due(times, follower.holdUntil, now);
    due(times, follower.crossAt, now);
  }
  for (const bubble of bubbles.values()) {
    due(times, bubble.at + bubble.ms, now);
    due(times, bubble.at + bubble.ms + BUBBLE_FADE_MS, now);
  }
  for (const key of says.keys()) {
    const found = talkOf(says, key, now);
    if (found === null) continue;
    due(times, found.at + found.ms, now);
    due(times, found.at + found.ms + BUBBLE_FADE_MS, now);
  }
  if (clocked) due(times, (Math.floor(now / SECOND) + 1) * SECOND, now);
  return times;
}

function legEnds(herd, now) {
  const ends = [];
  for (const { actor } of walkersOf(herd)) {
    if (walking(actor, now)) ends.push(actor.leg.end);
  }
  return ends;
}

/**
 * @param {number[]} times
 * @param {number} now
 * @param {number[]} exact
 * @returns {number | null}
 */
export function nextWake(times, now, exact = []) {
  if (times.length === 0) return null;
  const first = Math.max(Math.min(...times), now + MOTION.wakeMinMs);
  const window = first + MOTION.coalesceMs;
  const latest = Math.max(first, ...times.filter((at) => at <= window));
  return Math.min(latest, ...exact.map((at) => Math.max(at, first)));
}

/**
 * @param {{ herd: any, bubbles: Map<string, any>, says: Map<string, any>, clocked: boolean, lines: { x0: number, x1: number, y: number }[], ranks: Map<string, number>, marks: number[], now: number, grid?: any }} state
 * @returns {number | null}
 */
export function wakeAt(state) {
  const exact = [
    ...legEnds(state.herd, state.now),
    ...flipTimes(state),
    ...coverTimes(state.grid, state.herd, state.now),
    ...state.marks.filter((at) => at > state.now),
  ];
  return nextWake([...eventTimes(state), ...exact], state.now, exact);
}

export function phaseOf(herd, now, follow = null) {
  const pets = [];
  for (const creature of herd.creatures.values()) {
    if (now < creature.petUntil) pets.push(creature.id);
  }
  const followed = follow === null ? undefined : herd.creatures.get(follow);
  const stepping = followed !== undefined && walking(followed, now);
  return `${pets}|${stepping}`;
}

export function stackOf(herd, now, lines = []) {
  const stack = walkersOf(herd).map(({ id, actor }) => {
    const at = where(actor, now);
    return { id, x: at.x, y: footY(actor, now), half: 0, fixed: false };
  });
  lines.forEach((line, index) =>
    stack.push({
      id: lineId(index),
      x: (line.x0 + line.x1) / 2,
      y: line.y,
      half: (line.x1 - line.x0) / 2,
      fixed: true,
    })
  );
  return stack;
}

export function rankOf(stack) {
  const sorted = [...stack].sort((a, b) => a.y - b.y);
  return new Map(sorted.map(({ id }, index) => [id, index]));
}

export function crossed(before, stack) {
  const reach = MOTION.stackReach;
  for (let first = 0; first < stack.length; first++) {
    for (let second = first + 1; second < stack.length; second++) {
      const a = stack[first];
      const b = stack[second];
      if (a.fixed && b.fixed) continue;
      if (Math.abs(a.x - b.x) >= reach + a.half + b.half || Math.abs(a.y - b.y) >= reach) continue;
      if (!before.has(a.id) || !before.has(b.id)) continue;
      const was = before.get(a.id) - before.get(b.id);
      if (was * (a.y - b.y) < 0) return true;
    }
  }
  return false;
}
