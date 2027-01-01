import { isDeepStrictEqual } from "node:util";
import { isRecord } from "./payload.mjs";

const PICK_FIELDS = ["answers", "annotations"];
const PLAN_FIELDS = ["plan", "planFilePath"];

const onlyKeys = (value, keys) =>
  isRecord(value) && Object.keys(value).every((key) => keys.includes(key));

const withoutPicks = (input) =>
  Object.fromEntries(Object.entries(input).filter(([key]) => !PICK_FIELDS.includes(key)));

const picked = (answers, questions) => {
  if (!isRecord(answers) || !Array.isArray(questions)) return false;
  const asked = new Set(questions.map((item) => item?.question));
  const entries = Object.entries(answers);
  return (
    entries.length > 0 &&
    entries.every(([question, value]) => asked.has(question) && typeof value === "string")
  );
};

const KEEPS_BY_TOOL = {
  AskUserQuestion: (updated, input) =>
    isRecord(updated) &&
    !PICK_FIELDS.some((field) => Object.hasOwn(input, field)) &&
    isDeepStrictEqual(withoutPicks(updated), input) &&
    picked(updated.answers, input.questions),
  ExitPlanMode: (updated, input) =>
    onlyKeys(input, PLAN_FIELDS) && isDeepStrictEqual(updated, input),
};

const toolUse = (hook, { tool_name: tool, tool_input: input }) => {
  if (hook.permissionDecision === "allow")
    return (
      onlyKeys(hook, ["hookEventName", "permissionDecision", "updatedInput"]) &&
      KEEPS_BY_TOOL[tool](hook.updatedInput, input)
    );
  return (
    hook.permissionDecision === "deny" &&
    onlyKeys(hook, ["hookEventName", "permissionDecision", "permissionDecisionReason"]) &&
    typeof hook.permissionDecisionReason === "string"
  );
};

const DECIDES_BY_BEHAVIOR = {
  allow: (decision) => onlyKeys(decision, ["behavior"]),
  deny: (decision) =>
    onlyKeys(decision, ["behavior", "message"]) && typeof decision.message === "string",
};

const permission = (hook) => {
  const { decision } = hook;
  if (!onlyKeys(hook, ["hookEventName", "decision"]) || !isRecord(decision)) return false;
  if (!Object.hasOwn(DECIDES_BY_BEHAVIOR, decision.behavior)) return false;
  return DECIDES_BY_BEHAVIOR[decision.behavior](decision);
};

const CHECK_BY_EVENT = { PreToolUse: toolUse, PermissionRequest: permission };

export function printable(output, payload) {
  if (!onlyKeys(output, ["hookSpecificOutput"])) return false;
  const hook = output.hookSpecificOutput;
  const event = payload.hook_event_name;
  return isRecord(hook) && hook.hookEventName === event && CHECK_BY_EVENT[event](hook, payload);
}
