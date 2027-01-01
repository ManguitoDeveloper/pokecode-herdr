import { PROMPT_SOURCES } from "../composer.constants.js";

export const promptsOp = (cwd) => ({ op: "prompts", args: { cwd, sources: PROMPT_SOURCES } });

function caretAt(range) {
  if (range === null || range.start !== range.end) return null;
  return range.start;
}

export function canRecallUp(text, range, browsing) {
  if (text === "") return true;
  const caret = caretAt(range);
  return caret === 0 || (browsing && caret === text.length);
}

export function canRecallDown(text, range) {
  return text === "" || caretAt(range) === text.length;
}
