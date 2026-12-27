import { PROMPT_SOURCES } from "../composer.constants.js";

export const promptsOp = (cwd) => ({ op: "prompts", args: { cwd, sources: PROMPT_SOURCES } });

function caretAt(range) {
  if (range === null || range.start !== range.end) return null;
  return range.start;
}

export function canRecallUp(text, range) {
  if (text === "") return true;
  const caret = caretAt(range);
  return caret !== null && !text.slice(0, caret).includes("\n");
}

export function canStepDown(text, range, browsing) {
  if (!browsing) return false;
  const caret = caretAt(range);
  return caret !== null && !text.slice(caret).includes("\n");
}
