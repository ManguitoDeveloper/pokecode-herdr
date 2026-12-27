import { tooLargeItem } from "../fit.mjs";
import { clearHidden } from "../hidden.mjs";
import { capValue, cutText, firstLine } from "../normalize.mjs";
import { LIMITS, toolSummary } from "../protocol.mjs";
import { textOf, toolCall } from "./antigravity-lines.mjs";

const AGENT_TOOL = "invoke_subagent";
const LABEL_MAX_CHARS = 200;

const label = (text) =>
  Array.from(clearHidden(text.slice(0, LABEL_MAX_CHARS * 4)))
    .slice(0, LABEL_MAX_CHARS)
    .join("")
    .trim();

export function callItem(id, call, { at, encoded }) {
  const { name, input } = toolCall(call, encoded);
  if (name === AGENT_TOOL) {
    return {
      id,
      type: "agent",
      kind: label(textOf(input.TypeName)) || null,
      description: label(textOf(input.Role) || firstLine(textOf(input.Prompt))),
      running: true,
      last: null,
    };
  }
  const flags = { cut: false };
  const capped = capValue(input, flags);
  return {
    id,
    type: "tool",
    name,
    summary: toolSummary(name, name === "Bash" ? { command: input.command } : input),
    input: capped,
    output: null,
    error: false,
    running: true,
    ms: null,
    cut: flags.cut,
    at,
  };
}

const callMark = ({ type, name, kind, description, input }) =>
  JSON.stringify([type, name, kind, description, input && { ...input, direct: undefined }]);

export const sameCall = (left, right) => callMark(left) === callMark(right);

export function unreadItem(id, oversize) {
  if (oversize) return tooLargeItem(id);
  return { id, type: "error", kind: "error", text: "Part of this chat could not be read." };
}

export const elapsed = (item, endedAt) =>
  Number.isNaN(endedAt) ? null : Math.max(0, endedAt - item.at);

export function toolFields(item, result) {
  const output = cutText(result.body, LIMITS.TOOL_OUTPUT_BYTES);
  return {
    output: output.text,
    cut: item.cut || output.cut,
    error: result.failed,
    running: result.running,
    ms: elapsed(item, result.endedAt),
  };
}
