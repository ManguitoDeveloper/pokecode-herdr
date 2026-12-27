import { workingText } from "./working.js";

export const STATUS_BUDGET_SUMMARY = Object.freeze({ working: 3, blocked: 1, helpers: 0 });
export const COUNT_BUDGET = "00";
const CUT = "...";

function candidates(summary) {
  const list = [summary, { ...summary, helpers: 0 }];
  if (summary.working > 0) list.push({ ...summary, helpers: 0, blocked: 0 });
  return list.map(workingText);
}

function clip(text, maxWidth, measure) {
  let kept = [...text];
  while (kept.length > 0 && measure(`${kept.join("")}${CUT}`) > maxWidth) kept = kept.slice(0, -1);
  return `${kept.join("").trimEnd()}${CUT}`;
}

/**
 * @param {{ working: number, blocked: number, helpers: number }} summary
 * @param {number} maxWidth
 * @param {(text: string) => number} measure
 */
export function fitStatus(summary, maxWidth, measure) {
  const texts = candidates(summary);
  const fit = texts.find((text) => measure(text) <= maxWidth);
  if (fit !== undefined) return fit;
  return clip(texts[texts.length - 1], maxWidth, measure);
}
