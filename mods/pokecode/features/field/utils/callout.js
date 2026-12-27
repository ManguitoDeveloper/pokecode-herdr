import { harnessOfRecord, modelLabel } from "../../../shared/lib/harness/harness.js";

export const BUBBLE_FADE_MS = 400;
const FINISH = "finish";
export const LINE_MS = { start: 6000, progress: 5000, [FINISH]: 8000, launch: 8000, reply: 8000 };
const DEFAULT_LINE_MS = 8000;
const SAID_KINDS = new Set(["start", "progress"]);
const BUBBLE_TEXT_MAX = 80;
const INHERIT = "inherit";
const ELLIPSIS = "…";
const TOUCH_OPS = new Set(["read", "edit", "write"]);
const EXTENSION = /\.[A-Za-z0-9]{1,5}$/;
export const TOUCH_FRESH_MS = 120_000;
export const TAG_MIN_CHARS = 18;

export function clock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m ${String(total % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function modelName(id, harness) {
  return modelLabel(harnessOfRecord({ harness }), id);
}

export function modelLine(model, effort, harness) {
  const level = String(effort ?? "")
    .trim()
    .toLowerCase();
  const parts = [modelName(model, harness), level === INHERIT ? "" : level];
  return parts.filter(Boolean).join(" · ");
}

export function ellipsize(text, max, keep = 0) {
  const value = String(text ?? "");
  if (value.length <= max) return value;
  if (max <= 1) return value.slice(0, Math.max(0, max));
  const tail = Math.min(keep, Math.max(0, max - 3));
  return `${value.slice(0, max - 1 - tail)}${ELLIPSIS}${tail > 0 ? value.slice(-tail) : ""}`;
}

export function touchLine(touch, now, limit = Infinity) {
  if (!touch || !TOUCH_OPS.has(touch.op) || typeof touch.file !== "string" || touch.file === "")
    return "";
  if (!(touch.at > 0) || now - touch.at > TOUCH_FRESH_MS) return "";
  const room = Math.max(0, limit - touch.op.length - 1);
  const keep = EXTENSION.exec(touch.file)?.[0].length ?? 0;
  return `${touch.op} ${ellipsize(touch.file, room, keep)}`;
}

export function tagLines({
  label,
  species,
  harness,
  model,
  effort,
  project,
  touch,
  started,
  ended,
  now,
  limit = Infinity,
}) {
  const core = [
    { role: "name", text: label },
    { role: "species", text: species },
    { role: "model", text: modelLine(model, effort, harness) },
  ].filter((line) => line.text !== "");
  const room = Math.min(limit, Math.max(widest(core), TAG_MIN_CHARS));
  const rest = [
    { role: "project", text: ellipsize(project, room) },
    { role: "file", text: touchLine(touch, now, room) },
    { role: "time", text: started > 0 ? clock((ended ?? now) - started) : "" },
  ].filter((line) => line.text !== "");
  return [...core, ...rest];
}

export function widest(lines) {
  return Math.max(0, ...lines.map((line) => line.text.length));
}

export function firstLine(text, max = BUBBLE_TEXT_MAX) {
  const line = String(text ?? "")
    .split(/\r?\n/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .find(Boolean);
  if (!line) return "";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

export function lineMs(kind) {
  return LINE_MS[kind] ?? DEFAULT_LINE_MS;
}

export function helperLine({ finished, output, ended, say }) {
  if (finished) {
    const text = firstLine(output);
    return text !== "" && ended > 0 ? { kind: FINISH, text, at: ended } : null;
  }
  if (!say || !SAID_KINDS.has(say.kind) || !(say.at > 0)) return null;
  const text = firstLine(say.text);
  return text === "" ? null : { kind: say.kind, text, at: say.at };
}

export function syncBubbles(bubbles, helpers, creatures, now) {
  let changed = false;
  const holders = new Map();
  for (const creature of creatures.values()) {
    if (creature.helperKey !== null) holders.set(creature.helperKey, creature.id);
  }
  for (const helper of helpers) {
    const line = helper.line;
    if (!line) continue;
    const ms = lineMs(line.kind);
    if (now - line.at >= ms || (bubbles.get(helper.key)?.at ?? 0) >= line.at) continue;
    const creatureId = holders.get(helper.key);
    if (creatureId === undefined) continue;
    bubbles.set(helper.key, { creatureId, text: line.text, at: line.at, ms });
    changed = true;
  }
  for (const [key, bubble] of [...bubbles]) {
    if (now - bubble.at < bubble.ms + BUBBLE_FADE_MS) continue;
    bubbles.delete(key);
    changed = true;
  }
  return changed;
}

export function bubbleOf(bubbles, creatureId) {
  let found = null;
  for (const bubble of bubbles.values()) {
    if (bubble.creatureId === creatureId && (found === null || bubble.at > found.at))
      found = bubble;
  }
  return found;
}

export function bubbleOpacity(bubble, now) {
  return now - bubble.at < bubble.ms ? 1 : 0;
}

export function clocked(helpers) {
  return helpers.some((helper) => helper.status === "working" && helper.started > 0);
}

export function pulse(helpers, bubbles, now) {
  const ticking = clocked(helpers);
  const phases = [...bubbles.values()].map((bubble) => bubbleOpacity(bubble, now)).join("");
  return `${ticking ? Math.floor(now / 1000) : 0}:${phases}`;
}
