import { isAbsolute, resolve } from "node:path";
import { LIMITS } from "./protocol.mjs";
import { parseShell } from "./shellops.mjs";

export const STEP_CHARS = 140;

const FILE_TOOLS = new Map([
  ["Write", { field: "file_path", op: "write" }],
  ["Edit", { field: "file_path", op: "edit" }],
  ["MultiEdit", { field: "file_path", op: "edit" }],
  ["NotebookEdit", { field: "notebook_path", op: "edit" }],
]);

function clip(text) {
  if (text.length <= STEP_CHARS) return text;
  return `${text.slice(0, STEP_CHARS - 1).trimEnd()}…`;
}

export function firstSentence(markdown) {
  const line = markdown
    .split("\n")
    .map((part) => part.trim())
    .find((part) => part !== "");
  if (!line) return "";
  const plain = line.replace(/^(?:#{1,6}\s+|[-*+]\s+|>\s+|\d+[.)]\s+)/, "").replace(/\*\*|`/g, "");
  const sentence = /^.*?[.!?](?=\s|$)/.exec(plain);
  return clip(sentence ? sentence[0] : plain);
}

export function stopState(line, previous) {
  if (line?.type !== "assistant") return previous;
  return line.message?.stop_reason === "end_turn";
}

function absolute(path, cwd) {
  if (isAbsolute(path) || !cwd) return path;
  return resolve(cwd, path);
}

function fileOps(item, cwd) {
  if (item.error) return [];
  const tool = FILE_TOOLS.get(item.name);
  if (tool) {
    const path = item.input?.[tool.field];
    if (typeof path !== "string" || path === "") return [];
    return [{ path: absolute(path, cwd), op: tool.op, at: item.at, tool: item.name }];
  }
  if (item.name !== "Bash" || typeof item.input?.command !== "string") return [];
  return parseShell(item.input.command, cwd ?? null).map((found) => ({
    ...found,
    at: item.at,
    tool: item.name,
  }));
}

function runningOf(item, lastAt) {
  if (item.type === "tool" && item.running)
    return { tool: item.name, summary: item.summary || item.name, since: item.at };
  if (item.type === "agent" && item.running)
    return { tool: "Task", summary: item.description || "Task", since: lastAt ?? 0 };
  return null;
}

/**
 * @param {any[]} items
 * @param {{ cwd?: string, done?: boolean }} [options]
 */
export function buildActivity(items, { cwd, done = false } = {}) {
  const files = [];
  const commands = [];
  let text = null;
  let running = null;
  let lastAt = null;

  for (const item of items) {
    const active = runningOf(item, lastAt);
    if (typeof item.at === "number") lastAt = item.at;
    if (active) running = active;
    if ((item.type === "user" && item.midTurn !== true) || item.type === "text") running = null;
    const sentence = item.type === "text" ? firstSentence(item.md ?? "") : "";
    if (sentence !== "") text = { text: sentence, at: item.at };
    if (item.type !== "tool") continue;
    files.push(...fileOps(item, cwd));
    if (item.name === "Bash" && typeof item.input?.command === "string") {
      commands.push({ id: item.id, command: item.input.command, at: item.at, ok: !item.error });
    }
  }

  let step = text;
  if (running) step = { text: clip(running.summary), at: running.since };

  return {
    step,
    running,
    commands: commands.reverse().slice(0, LIMITS.MAX_COMMANDS),
    files: files.reverse().slice(0, LIMITS.MAX_FILES),
    done,
  };
}
