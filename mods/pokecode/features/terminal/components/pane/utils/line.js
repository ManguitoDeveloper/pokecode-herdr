import { canRecall } from "../../../../composer/composer.model.js";

export const HISTORY_LIMIT = 100;
export const PLACEHOLDER = "Type a command…";
export const PROMPT_GLYPH = "$";

export const SHELL_KEYS = Object.freeze([
  Object.freeze({
    id: "interrupt",
    label: "Ctrl+C",
    keys: Object.freeze(["ctrl+c"]),
    tip: "Interrupt the running command",
  }),
  Object.freeze({
    id: "end",
    label: "Ctrl+D",
    keys: Object.freeze(["ctrl+d"]),
    tip: "End of input",
  }),
  Object.freeze({
    id: "tab",
    label: "Tab",
    keys: Object.freeze(["tab"]),
    tip: "Complete in the terminal",
  }),
  Object.freeze({
    id: "escape",
    label: "Esc",
    keys: Object.freeze(["esc"]),
    tip: "Send Esc to the terminal",
  }),
  Object.freeze({
    id: "up",
    label: "↑",
    keys: Object.freeze(["up"]),
    tip: "Previous command in the terminal",
  }),
  Object.freeze({
    id: "down",
    label: "↓",
    keys: Object.freeze(["down"]),
    tip: "Next command in the terminal",
  }),
  Object.freeze({
    id: "enter",
    label: "⏎",
    keys: Object.freeze(["enter"]),
    tip: "Press Enter in the terminal",
  }),
]);

export function keyById(id) {
  return SHELL_KEYS.find((entry) => entry.id === id) ?? null;
}

export function remember(list, line) {
  const text = String(line ?? "");
  if (text.trim() === "" || list[0] === text) return list;
  return [text, ...list].slice(0, HISTORY_LIMIT);
}

export function lineAction(event, { text, range, browsing }) {
  const control = event.modifiers?.control === true;
  if (control && event.key === "c") return "interrupt";
  if (control && event.key === "d" && text === "") return "end";
  if (event.key === "escape") return "leave";
  if (event.key === "up" && canRecall(text, range, browsing)) return "older";
  if (event.key === "down" && browsing) return "newer";
  return null;
}
