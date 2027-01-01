import {
  HELD_COPY,
  HELD_EXTRA_LABELS,
  HELD_FIELD_LABELS,
  HELD_FLAGS,
  HELD_SHEET_LINES,
  HELD_TINY_AREA,
} from "./held-copy.js";
import { markedInline, markedLines, visibleProse, wrapped } from "./visible.js";

const PRIMARY_BY_TOOL = Object.freeze({
  Bash: "command",
  Read: "file_path",
  Write: "file_path",
  Edit: "file_path",
  MultiEdit: "file_path",
  NotebookEdit: "notebook_path",
  WebFetch: "url",
  WebSearch: "query",
});

const cache = new WeakMap();

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const labelOf = (key) => HELD_FIELD_LABELS[key] ?? markedInline(key);

function nested(label, entries, empty) {
  if (entries.length === 0) return [`${label}: ${empty}`];
  return entries.flatMap(([name, value]) => fieldLines(name, value));
}

function fieldLines(label, value) {
  if (Array.isArray(value))
    return nested(
      label,
      value.map((entry, at) => [`${label} ${at + 1}`, entry]),
      "[]"
    );
  if (isRecord(value))
    return nested(
      label,
      Object.entries(value).map(([key, entry]) => [`${label} · ${labelOf(key)}`, entry]),
      "{}"
    );
  if (typeof value !== "string") return [`${label}: ${JSON.stringify(value)}`];
  const lines = markedLines(value);
  if (lines.length === 1) return [`${label}: ${lines[0]}`];
  return [`${label}:`, ...lines];
}

function extraLines(ask) {
  return Object.keys(HELD_EXTRA_LABELS)
    .filter((key) => typeof ask[key] === "string" && ask[key] !== "")
    .filter((key) => ask[key] !== ask.input?.[key])
    .flatMap((key) => fieldLines(HELD_EXTRA_LABELS[key], ask[key]));
}

function callLines(ask) {
  const input = ask.input ?? {};
  const named = PRIMARY_BY_TOOL[ask.tool];
  const primary = typeof input[named] === "string" ? named : null;
  const says = typeof input.description === "string" ? "description" : null;
  const flags = Object.keys(HELD_FLAGS).filter((key) => Object.hasOwn(input, key));
  const placed = new Set([primary, says, ...flags]);
  const rest = Object.keys(input).filter((key) => !placed.has(key));
  return [
    ...(primary === null ? [] : markedLines(input[primary])),
    ...flags.flatMap((key) => fieldLines(key, input[key])),
    ...(says === null ? [] : [HELD_COPY.says, ...markedLines(input[says])]),
    ...rest.flatMap((key) => fieldLines(labelOf(key), input[key])),
  ];
}

function planLines(ask) {
  const { plan, ...rest } = ask.input ?? {};
  return [
    ...String(plan ?? "")
      .split("\n")
      .map(visibleProse),
    ...Object.entries(rest).flatMap(([key, value]) => fieldLines(labelOf(key), value)),
  ];
}

function heldDoc(ask) {
  const source = ask.input ?? ask;
  const known = cache.get(source);
  if (known !== undefined) return known;
  const lines = [...(ask.kind === "plan" ? planLines(ask) : callLines(ask)), ...extraLines(ask)];
  const shown = lines.every((line) => line === "") ? [HELD_COPY.nothing] : lines;
  const rows = shown.flatMap((line) => wrapped(line));
  const doc = { rows, text: rows.join("\n") };
  cache.set(source, doc);
  return doc;
}

export const heldSignature = (ask) =>
  JSON.stringify([ask.kind, ask.tool, ask.modes ?? null, ask.cut === true, heldDoc(ask).text]);

export function heldSheet(ask, offset = 0, size = HELD_SHEET_LINES) {
  const { rows } = heldDoc(ask);
  const from = Math.min(Math.max(0, offset), Math.max(0, rows.length - 1));
  const to = Math.min(rows.length, from + size);
  return {
    rows: rows.slice(from, to),
    from: from + 1,
    to,
    total: rows.length,
    paged: from > 0 || rows.length > size,
  };
}

export const isMeasured = (room, key) =>
  room?.key === key && room.view !== undefined && room.content !== undefined;

export function fitsRoom(room, key) {
  if (!isMeasured(room, key)) return false;
  return room.view > 0 && room.content > 0 && room.content <= room.view + 0.5;
}

export function crampedAt(ask, area) {
  if (!ask?.held) return false;
  return area < (ask.kind === "question" ? HELD_TINY_AREA.question : HELD_TINY_AREA.other);
}

export function isTiny(state) {
  if (!state.ask?.held || (state.stage ?? "choose") !== "choose") return false;
  return state.room?.tiny === true || crampedAt(state.ask, state.area);
}

export function warningsOf(ask) {
  return Object.entries(HELD_FLAGS)
    .filter(([key]) => ![undefined, false].includes(ask.input?.[key]))
    .map(([, text]) => text);
}
