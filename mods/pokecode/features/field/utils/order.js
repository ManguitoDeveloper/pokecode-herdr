import { MOTION } from "../../../shared/theme/tokens.js";
import { shelterBox } from "./outside.js";
import { frontOf } from "./shelter.js";
import { where } from "./bodies.js";

const AFTER_MS = 1;

export function linesOf(maps, shelter) {
  const box = shelterBox(shelter, maps.tile);
  const front =
    box === null ? [] : [{ x0: box.x, x1: box.x + box.w, y: frontOf(shelter, maps.tile) }];
  return [...(maps.camp?.feet ?? []), ...front];
}

export function lineId(index) {
  return `line:${index}`;
}

export function walkersOf(herd) {
  return [
    ...[...herd.creatures.values()].map((actor) => ({ id: actor.id, actor })),
    ...[...herd.followers.values()].map((actor) => ({ id: actor.id, actor })),
    ...[...herd.trainers.values()].map((actor) => ({ id: actor.key, actor })),
  ];
}

function segmentOf(actor, now) {
  const leg = actor.leg;
  if (!leg || now >= leg.end) {
    const at = where(actor, now);
    return { from: at, to: at, t0: now, t1: Infinity, half: 0 };
  }
  return { from: leg.from, to: leg.to, t0: leg.start, t1: leg.end, half: 0 };
}

function lineSegment(line, now) {
  const at = { x: (line.x0 + line.x1) / 2, y: line.y };
  return { from: at, to: at, t0: now, t1: Infinity, half: (line.x1 - line.x0) / 2 };
}

function pointAt(seg, t) {
  const u = Math.min(1, Math.max(0, (t - seg.t0) / (seg.t1 - seg.t0)));
  return {
    x: seg.from.x + (seg.to.x - seg.from.x) * u,
    y: seg.from.y + (seg.to.y - seg.from.y) * u,
  };
}

function within(g0, g1, limit) {
  if (g0 === g1) return Math.abs(g0) < limit ? [0, 1] : null;
  const [a, b] = [(-limit - g0) / (g1 - g0), (limit - g0) / (g1 - g0)];
  const range = [Math.max(0, Math.min(a, b)), Math.min(1, Math.max(a, b))];
  return range[0] < range[1] ? range : null;
}

function meet(first, second) {
  if (first === null || second === null) return null;
  const range = [Math.max(first[0], second[0]), Math.min(first[1], second[1])];
  return range[0] < range[1] ? range : null;
}

function staleFrom(d0, d1, was) {
  const [s0, s1] = [d0 * was < 0, d1 * was < 0];
  if (s0 && s1) return [0, 1];
  if (!s0 && !s1) return null;
  const root = d0 / (d0 - d1);
  return s0 ? [0, root] : [root, 1];
}

function staleAt(a, b, was, now) {
  const lo = Math.max(now, a.t0, b.t0);
  const hi = Math.min(a.t1, b.t1);
  if (!(hi > lo)) return null;
  const [a0, b0, a1, b1] = [pointAt(a, lo), pointAt(b, lo), pointAt(a, hi), pointAt(b, hi)];
  const reach = MOTION.stackReach;
  const near = meet(
    within(a0.x - b0.x, a1.x - b1.x, reach + a.half + b.half),
    within(a0.y - b0.y, a1.y - b1.y, reach)
  );
  const range = meet(near, staleFrom(a0.y - b0.y, a1.y - b1.y, was));
  return range === null ? null : lo + (hi - lo) * range[0];
}

function counted(first, second, ranks) {
  if (!ranks.has(second.id)) return false;
  const moving = second.seg.t1 !== Infinity;
  return !moving || second.index > first.index;
}

function pairTimes(first, items, ranks, now) {
  const times = [];
  for (const second of items) {
    if (second.index === first.index || !counted(first, second, ranks)) continue;
    const was = ranks.get(first.id) - ranks.get(second.id);
    const found = staleAt(first.seg, second.seg, was, now);
    if (found !== null && found >= now) times.push(Math.ceil(found) + AFTER_MS);
  }
  return times;
}

/**
 * @param {{ herd: any, lines: { x0: number, x1: number, y: number }[], ranks: Map<string, number>, now: number }} state
 * @returns {number[]}
 */
export function flipTimes({ herd, lines, ranks, now }) {
  const items = [
    ...walkersOf(herd).map(({ id, actor }) => ({ id, seg: segmentOf(actor, now) })),
    ...lines.map((line, index) => ({ id: lineId(index), seg: lineSegment(line, now) })),
  ].map((item, index) => ({ ...item, index }));
  return items
    .filter((item) => item.seg.t1 !== Infinity && ranks.has(item.id))
    .flatMap((item) => pairTimes(item, items, ranks, now));
}
