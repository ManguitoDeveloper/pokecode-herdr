const COUNTED = ["field", "water", "ground", "actors", "over", "labels", "beyond"];

/** @param {Record<string, unknown>} stage */
export function stageElements(stage) {
  let count = 0;
  for (const key of COUNTED) count += Array.isArray(stage[key]) ? stage[key].length : 0;
  return count;
}
