import { MOTION } from "../../../shared/theme/tokens.js";

export const APPEAR_MS = 150;
export const RESIDENT = { rx: 24, ry: 20, cy: -20 };
export const TRAINER = { rx: 18, ry: 26, cy: -26 };
export const WALKER = { rx: 14, ry: 24, cy: -24 };
export const CELL = 8;
export const SEEN_TRAINER = Object.freeze({ left: -22, top: -56, right: 22, bottom: 2 });
export const SEEN_MASCOT = Object.freeze({
  "0098": Object.freeze({ left: -26, top: -42, right: 26, bottom: 18 }),
  "0698": Object.freeze({ left: -26, top: -52, right: 26, bottom: 12 }),
});
export const STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export function apart(a, aBody, b, bBody, gap) {
  const dx = a.x - b.x;
  const dy = a.y + aBody.cy - (b.y + bBody.cy);
  const rx = aBody.rx + bBody.rx + gap;
  const ry = aBody.ry + bBody.ry + gap;
  return (dx / rx) ** 2 + (dy / ry) ** 2 >= 1;
}

export function flood(mask, start) {
  const seen = new Uint8Array(mask.cells.length);
  if (mask.cells[start] !== 1) return seen;
  const queue = [start];
  seen[start] = 1;
  for (let head = 0; head < queue.length; head++) {
    const col = queue[head] % mask.cols;
    const row = (queue[head] - col) / mask.cols;
    for (const [dc, dr] of STEPS) {
      const nextCol = col + dc;
      const nextRow = row + dr;
      if (nextCol < 0 || nextRow < 0 || nextCol >= mask.cols || nextRow >= mask.rows) continue;
      const next = nextRow * mask.cols + nextCol;
      if (seen[next] === 1 || mask.cells[next] !== 1) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return seen;
}

export function chainStart(leg, now) {
  if (leg === null || leg === undefined) return now;
  const late = now - leg.end;
  return late >= 0 && late <= MOTION.catchupMs ? leg.end : now;
}

const PLACE_REASONS = new Set(["lift", "carry", "drop", "halt", "reset"]);

export function place(actor, point, reason) {
  if (!PLACE_REASONS.has(reason)) return false;
  if (reason === "reset") actor.resets = (actor.resets ?? 0) + 1;
  actor.pos = point;
  return true;
}

export function walking(actor, now) {
  return actor.leg !== null && now < actor.leg.end;
}

export function footY(actor, now) {
  return where(actor, now).y;
}

export function where(actor, now) {
  const leg = actor.leg;
  if (!leg) return actor.pos;
  const t = Math.min(1, Math.max(0, (now - leg.start) / (leg.end - leg.start)));
  return {
    x: leg.from.x + (leg.to.x - leg.from.x) * t,
    y: leg.from.y + (leg.to.y - leg.from.y) * t,
  };
}
