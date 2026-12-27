import { walking, where } from "../../utils/bodies.js";

const DOT_GAP = 24;
const MAX_DOTS = 12;
const GAIT_LIMIT = 0.2;

const ACTOR_SETS = { creature: "creatures", trainer: "trainers" };

/** @type {(actor: object, manifest: object) => { snapped: number, error: number } | null} */
export const NO_GAIT = () => null;

export function debugId(kind, key) {
  return `${kind}:${key}`;
}

export function dotsOf(from, to) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.min(MAX_DOTS, Math.floor(length / DOT_GAP));
  const dots = [];
  for (let at = 1; at <= count; at++) {
    const t = (at * DOT_GAP) / length;
    dots.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  }
  return dots;
}

export function speedOf(leg) {
  const length = Math.hypot(leg.to.x - leg.from.x, leg.to.y - leg.from.y);
  return Math.round((length * 1000) / (leg.end - leg.start));
}

function gaitText(gait) {
  const percent = Math.round(gait.error * 100);
  const sign = percent > 0 ? "+" : "";
  return [`snap ${gait.snapped} px/s`, `stride ${sign}${percent}%`];
}

function cycleText(gait, leg, now) {
  const frame = Math.floor((((now - leg.start) % gait.ms) / gait.ms) * gait.frames) + 1;
  const reach = Math.round((gait.snapped * gait.ms) / 1000);
  return [`walk ${frame}/${gait.frames}`, `${reach} px/cyc`];
}

export function labelOf(rank, leg, gait, now = 0) {
  const parts = [`#${rank}`];
  if (leg !== null) parts.push(`${speedOf(leg)} px/s`);
  if (leg !== null && gait !== null) parts.push(...gaitText(gait));
  if (leg !== null && gait?.frames > 0) parts.push(...cycleText(gait, leg, now));
  return parts.join(" · ");
}

export function debugRows(s, stage, ringed, gaitOf = NO_GAIT) {
  const rows = [];
  stage.actors.forEach((item, rank) => {
    const set = ACTOR_SETS[item.kind];
    const actor = set === undefined ? undefined : s.herd[set].get(item.key);
    if (actor === undefined) return;
    const moving = walking(actor, s.now);
    const leg = moving ? actor.leg : null;
    const foot = where(actor, s.now);
    const gait = leg === null ? null : gaitOf(actor, s.manifest);
    rows.push({
      id: debugId(item.kind, item.key),
      foot,
      dots: leg === null ? [] : dotsOf(foot, leg.to),
      label: labelOf(rank, leg, gait, s.now),
      off: gait !== null && Math.abs(gait.error) > GAIT_LIMIT,
      ring: ringed.has(debugId(item.kind, item.key)),
    });
  });
  return rows;
}
