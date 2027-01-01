import { readTextFile } from "herdr";
import { writeHidden } from "./hidden.js";

export const PULSE_FILE = ".pokecode-pulse.json";
export const PULSE_GAP_MS = 60_000;
export const PULSE_KEPT = 20;
const QUIET_KINDS = ["hidden", "resting"];
const QUIET_KEPT = 3;

const REASONS = new Map([
  ["blank", ["assets", "world"]],
  ["picture", ["map", "sprite", "blur", "source"]],
  ["pages", ["missing", "hang", "error", "build"]],
  [
    "part",
    [
      "view",
      "dock",
      "bar",
      "bench",
      "focus",
      "turns",
      "expected-terminal",
      "held",
      "link",
      "progress",
      "sidebar",
      "composer",
      "chat",
      "tick",
      "late-read",
      "look",
      "default-space",
      "alive",
      "card",
      "usage",
      "radio",
      "changes",
      "chips",
      "terminal",
      "waiting",
      "reconcile",
      "follow",
      "command",
      "chat-loop",
      "media",
      "tail",
      "theme",
      "file",
      "problems",
      "explorer",
    ],
  ],
]);
const KINDS = new Set(["late", "restarted", "error", "resting", "hidden", ...REASONS.keys()]);
const ERROR_TYPES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "EvalError",
  "URIError",
  "InternalError",
  "AggregateError",
]);
const OWN_PATH = /^(?:app|features|shared)\/(?:[a-z0-9-]+\/)*[a-z0-9.-]+\.js$/;
const OWN_FRAME =
  /(?:mods\/pokecode\/(?![^\n]*mods\/pokecode\/)|^\s*at (?:[^(\n]*\()?|^)((?:app|features|shared)\/(?:[a-z0-9-]+\/)*[a-z0-9.-]+\.js)(?:\?[^\s:()]*)?:(\d+)/m;

const count = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
const typeOf = (name) => (ERROR_TYPES.has(name) ? name : "Error");

export function errorOf(error) {
  const frame = OWN_FRAME.exec(String(error?.stack ?? ""));
  return {
    error: typeOf(error?.name),
    file: frame === null ? null : frame[1],
    line: frame === null ? 0 : Number(frame[2]),
  };
}

function eventOf(raw) {
  if (!KINDS.has(raw?.kind)) return null;
  const event = {
    at: count(raw.at),
    copy: count(raw.copy),
    kind: raw.kind,
    ticks: count(raw.ticks),
    steps: count(raw.steps),
    redraws: count(raw.redraws),
    active: raw.active === true,
    shown: raw.shown === true,
    resting: raw.resting === true,
    late: count(raw.late),
  };
  if (REASONS.has(raw.kind)) {
    event.reason = REASONS.get(raw.kind).includes(raw.reason) ? raw.reason : null;
  }
  if (raw.kind !== "error" && raw.error === undefined) return event;
  return { ...event, ...failureOf(raw) };
}

function failureOf(raw) {
  const file = typeof raw.file === "string" && OWN_PATH.test(raw.file) ? raw.file : null;
  return { error: typeOf(raw.error), file, line: count(raw.line) };
}

function kept(events) {
  const room = new Map(QUIET_KINDS.map((kind) => [kind, QUIET_KEPT]));
  const newest = [...events].reverse().filter(({ kind }) => {
    if (!room.has(kind)) return true;
    const left = room.get(kind);
    room.set(kind, left - 1);
    return left > 0;
  });
  return newest.reverse().slice(-PULSE_KEPT);
}

function storedEvents(text) {
  try {
    const { events } = JSON.parse(text);
    return events.map(eventOf).filter(Boolean);
  } catch {
    return [];
  }
}

export function createPulseRecord(path, now) {
  let events = [];
  let known = null;
  let loaded = false;
  let dirty = false;
  let wroteAt = -Infinity;

  const load = async () => {
    if (loaded) return;
    known = await readTextFile(path);
    loaded = true;
    events = kept([...storedEvents(known), ...events]);
  };

  const save = async () => {
    try {
      await load();
    } catch {
      dirty = true;
      return;
    }
    const text = `${JSON.stringify({ events })}\n`;
    const before = known;
    known = text;
    await writeHidden(path, text, before);
  };

  const flush = () => {
    if (!dirty || now() - wroteAt < PULSE_GAP_MS) return;
    dirty = false;
    wroteAt = now();
    save();
  };

  const add = (raw) => {
    const event = eventOf(raw);
    if (event === null) return;
    events = kept([...events, event]);
    dirty = true;
    flush();
  };

  return { path, add, flush };
}

let shared = null;
let copies = 0;

export function openPulse(path, now) {
  if (shared?.path !== path) shared = createPulseRecord(path, now);
  return shared;
}

export function nextCopy() {
  copies += 1;
  return copies;
}
