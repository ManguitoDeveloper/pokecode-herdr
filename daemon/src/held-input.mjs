import { HIDDEN_CHARS } from "./hidden.mjs";

export const HELD_LIMITS = Object.freeze({
  BYTES: 262144,
  STRING: 200000,
  DEPTH: 8,
  NODES: 2000,
  KEY: 200,
  QUESTIONS: 4,
  OPTIONS: 8,
  QUESTION: 2000,
  HEADER: 200,
  LABEL: 500,
  DESCRIPTION: 4000,
  PREVIEW: 20000,
});

const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PLACE = /^[A-Za-z0-9_.:-]{1,80}$/;
const TOOL = /^[A-Za-z0-9_-]{1,128}$/;
const HIDDEN = new RegExp(String.raw`(?![\t\n\r])[${HIDDEN_CHARS}\p{Cs}]|\r(?!\n)`, "u");
const EMOJI_GLUE =
  /(?<=\p{Emoji})\uFE0F|(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})/gu;
const BREAKS = /[\t\n\r]/;

const ASKING_TOOLS = Object.freeze(["AskUserQuestion", "ExitPlanMode"]);
const PICK_FIELDS = Object.freeze(["answers", "annotations"]);
const PLAN_FIELDS = Object.freeze(["plan", "planFilePath"]);
const TAKES_BY_EVENT = Object.freeze({
  PreToolUse: (tool) => ASKING_TOOLS.includes(tool),
  PermissionRequest: (tool) => !ASKING_TOOLS.includes(tool),
});

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export const isPlace = (value) => typeof value === "string" && PLACE.test(value);

export const isSession = (value) => typeof value === "string" && SESSION.test(value);

const hides = (value) => HIDDEN.test(value);

const hidesInProse = (value) => HIDDEN.test(value.replace(EMOJI_GLUE, ""));

const sized = (value, max) => typeof value === "string" && value !== "" && value.length <= max;

const prose = (value, max) => sized(value, max) && !hidesInProse(value);

const proseLine = (value, max) => prose(value, max) && !BREAKS.test(value);

const strictLine = (value, max) => sized(value, max) && !hides(value) && !BREAKS.test(value);

const optional = (value, check) => value === undefined || check(value);

const listOf = (value, max, check) =>
  Array.isArray(value) && value.length >= 1 && value.length <= max && value.every(check);

const optionOk = (option) =>
  isRecord(option) &&
  strictLine(option.label, HELD_LIMITS.LABEL) &&
  optional(option.description, (d) => d === "" || prose(d, HELD_LIMITS.DESCRIPTION)) &&
  optional(option.preview, (p) => p === "" || prose(p, HELD_LIMITS.PREVIEW));

const questionOk = (item) =>
  isRecord(item) &&
  prose(item.question, HELD_LIMITS.QUESTION) &&
  optional(item.header, (header) => proseLine(header, HELD_LIMITS.HEADER)) &&
  optional(item.multiSelect, (multi) => typeof multi === "boolean") &&
  listOf(item.options, HELD_LIMITS.OPTIONS, optionOk);

const distinct = (list) => new Set(list.map((item) => item.question)).size === list.length;

const INPUT_BY_TOOL = Object.freeze({
  AskUserQuestion: (input) =>
    !PICK_FIELDS.some((field) => Object.hasOwn(input, field)) &&
    listOf(input.questions, HELD_LIMITS.QUESTIONS, questionOk) &&
    distinct(input.questions),
  ExitPlanMode: (input) =>
    Object.keys(input).every((key) => PLAN_FIELDS.includes(key)) &&
    prose(input.plan, HELD_LIMITS.STRING) &&
    optional(input.planFilePath, (path) => strictLine(path, HELD_LIMITS.QUESTION)),
});

const keyOk = (key) => key !== "__proto__" && key.length <= HELD_LIMITS.KEY && !hides(key);

function walk(value, depth, seen) {
  seen.nodes += 1;
  if (seen.nodes > HELD_LIMITS.NODES) return "too_large";
  if (typeof value === "string") {
    if (value.length > HELD_LIMITS.STRING) return "too_large";
    return seen.hides(value) ? "invalid" : null;
  }
  if (value === null || typeof value !== "object") return null;
  if (depth >= HELD_LIMITS.DEPTH) return "invalid";
  if (!Object.keys(value).every(keyOk)) return "invalid";
  for (const child of Object.values(value)) {
    const problem = walk(child, depth + 1, seen);
    if (problem !== null) return problem;
  }
  return null;
}

export function shapeProblem(input, tool) {
  if (!isRecord(input)) return "invalid";
  return walk(input, 0, { nodes: 0, hides: ASKING_TOOLS.includes(tool) ? hidesInProse : hides });
}

function inputProblem(tool, input) {
  const problem = shapeProblem(input, tool);
  if (problem !== null) return problem;
  if (Buffer.byteLength(JSON.stringify(input)) > HELD_LIMITS.BYTES) return "too_large";
  const check = INPUT_BY_TOOL[tool];
  return !check || check(input) ? null : "invalid";
}

const isTool = (value) => typeof value === "string" && TOOL.test(value);

const headerOk = ({ req, session, tool, pane, tab }) =>
  typeof req === "number" &&
  isSession(session) &&
  isTool(tool) &&
  optional(pane, isPlace) &&
  optional(tab, isPlace);

export function readHold(message) {
  const { event, tool, session, input, pane = null, tab = null, req } = message;
  if (!headerOk(message)) return { why: "invalid" };
  if (!Object.hasOwn(TAKES_BY_EVENT, event) || !TAKES_BY_EVENT[event](tool))
    return { why: "ignored" };
  const why = inputProblem(tool, input);
  if (why !== null) return { why };
  return { hold: { req, event, tool, session, pane, tab, input } };
}
