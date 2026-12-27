import { CHAR_WIDTH } from "../../shared/theme/paper/paper.js";

const MIN_COLUMN = 0.12;

const sum = (numbers) => numbers.reduce((total, value) => total + value, 0);

function fillShares(weights, minimums) {
  const shares = minimums.map(() => 0);
  const open = new Set(weights.keys());
  let room = 1;
  while (open.size > 0) {
    const total = sum([...open].map((at) => weights[at]));
    const low = [...open].filter((at) => (weights[at] / total) * room < minimums[at]);
    for (const at of open) shares[at] = (weights[at] / total) * room;
    if (low.length === 0) break;
    for (const at of low) {
      shares[at] = minimums[at];
      room -= minimums[at];
      open.delete(at);
    }
  }
  return shares;
}

/**
 * @param {{ weights: number[], runs: number[] }} block
 * @param {{ room: number, size: number, pad: number }} fit
 */
export function columnShares({ weights, runs }, { room, size, pad }) {
  const floor = Math.min(MIN_COLUMN, 1 / weights.length);
  const minimums = runs.map((run) => Math.max(floor, (run * CHAR_WIDTH * size + pad * 2) / room));
  const need = sum(minimums);
  if (need >= 1) return minimums.map((minimum) => minimum / need);
  return fillShares(weights, minimums);
}
