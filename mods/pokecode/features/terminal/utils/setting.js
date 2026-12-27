import { dialogBlock, readScreen, STATES } from "./screen-state.js";

export const SETTING_REFUSALS = Object.freeze({
  working: "Wait for Claude to finish, then pick again",
  blocked: "Answer Claude's question in the terminal first, then pick again",
  dialog: "A dialog is open in the terminal. Close it, then pick again",
  badValue: "That value cannot be sent to the terminal",
  busy: "Another change is still being applied in that terminal",
  unconfirmed: "Claude did not confirm the change. Check the terminal",
  unknown: "Could not read the terminal state. Try again in a moment",
  moved: "Claude started something while the change was being sent. Pick again",
  draft: "Send or clear the draft in the terminal first",
  layout: "Could not read the prompt on that terminal. Try again in a moment",
  started: "Claude started a turn; the change applies after it",
  confirmHere: "Confirm the switch in the terminal",
  kept: "Model not changed: the switch was declined in the terminal",
  notConfirmed: "Not confirmed yet: answer the switch question in the terminal",
});

const VALUE = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,79}$/;
const LEVELS = new Set(["low", "medium", "high", "xhigh", "max"]);
const RESULT_LINE = /^\s*⎿\s+(.*\S)\s*$/;
const COMMAND_LINE = /^\s*❯\s+(\/\S.*?)\s*$/;
export const IDLE_STATES = new Set(["idle", "done"]);

const OUTCOMES = {
  model: [
    { pattern: /^Set model to (.+?)(?: and saved.*)?$/, state: "set" },
    { pattern: /^Kept model as (.+)$/, state: "kept" },
    { pattern: /^(?:Invalid|Unknown|Unrecognized|Could not|Model .*not).*/i, state: "error" },
  ],
  effort: [
    { pattern: /^Set effort level to (\w+)/, state: "set" },
    { pattern: /^Invalid argument.*/, state: "error" },
    { pattern: /^(?:Unknown|Unrecognized).*/i, state: "error" },
  ],
};

const rowsOf = (screen) => String(screen ?? "").split("\n");

export function settingText(kind, value) {
  if (typeof value !== "string" || !VALUE.test(value)) throw new Error(SETTING_REFUSALS.badValue);
  if (kind === "effort" && !LEVELS.has(value)) throw new Error(SETTING_REFUSALS.badValue);
  return `/${kind} ${value}`;
}

const runsMidTurn = (kind) => kind === "effort";

function runningRefusal({ state, read, kind }) {
  if (runsMidTurn(kind)) return null;
  if (state === "working" || read.state === "working") return "working";
  return null;
}

function statusRefusal(state, kind) {
  if (state === null || state === undefined) return "unknown";
  if (IDLE_STATES.has(state) || (runsMidTurn(kind) && state === "working")) return null;
  return "working";
}

export function refusalOf({ state, screen, prompt, kind = null }) {
  if (prompt?.kind === "confirm") return "dialog";
  if (state === "blocked" || prompt) return "blocked";
  const read = readScreen(screen);
  if (read.state === "ask") return "blocked";
  if (read.state === "dialog") return "dialog";
  const refusal = runningRefusal({ state, read, kind }) ?? statusRefusal(state, kind);
  if (refusal !== null) return refusal;
  if (read.state === "starting") return "layout";
  if (read.draft.empty !== true) return "draft";
  return null;
}

const echoRows = (rows, text) =>
  rows.flatMap((row, index) => (COMMAND_LINE.exec(row)?.[1] === text ? [index] : []));

export function echoCount(screen, text) {
  return echoRows(rowsOf(screen), text).length;
}

function resultAfter(screen, text, echoes) {
  const rows = rowsOf(screen);
  const echoed = echoRows(rows, text);
  if (echoed.length <= echoes) return null;
  for (const row of rows.slice(echoed.at(-1) + 1)) {
    const line = RESULT_LINE.exec(row)?.[1];
    if (line !== undefined) return line;
  }
  return null;
}

export function outcomeOf(kind, text, screen, { echoes = 0 } = {}) {
  if (kind === "model" && dialogBlock(screen) !== null) return { state: "confirm", text: null };
  const line = resultAfter(screen, text, echoes);
  if (line === null) return { state: "pending", text: null };
  for (const { pattern, state } of OUTCOMES[kind]) {
    const match = pattern.exec(line);
    if (match) return { state, text: match[1] ?? line };
  }
  return { state: "error", text: line };
}

export function queuedOn(kind, text, screen, { echoes = 0 } = {}) {
  if (!runsMidTurn(kind) || echoCount(screen, text) <= echoes) return false;
  if (readScreen(screen).state !== STATES.working) return false;
  return outcomeOf(kind, text, screen, { echoes }).state === "pending";
}
