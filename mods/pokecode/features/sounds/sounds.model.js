import { soundPath } from "../../shared/assets/assets.js";
import { SOUND_EVENTS } from "../../shared/constants/sound-events.constants.js";

export const COALESCE_MS = 300;
export const CUE_FRESH_MS = 4000;
export const DEFAULT_COOLDOWN_MS = 2000;
export const COOLDOWN_MS = { agentStart: 3000, agentDone: 3000 };
export const UI_RETRIGGER_MS = 60;
export const UI_MAX_VOICES = 2;
export const UI_PAIR_MS = 80;

const AUDIO_EXTENSION = /\.(ogg|mp3)$/i;

const isEvent = (id) => Object.hasOwn(SOUND_EVENTS, id);
const isPlainObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const keyOf = (path) => path.replace(AUDIO_EXTENSION, "");

function fromEntry(entry) {
  if (!isPlainObject(entry)) return {};
  const found = {};
  if (typeof entry.on === "boolean") found.on = entry.on;
  if (typeof entry.file === "string" && entry.file !== "") found.file = keyOf(entry.file);
  return found;
}

function fromPick(value) {
  if (value === null) return { on: false };
  if (typeof value === "string" && value !== "") return { on: true, file: keyOf(value) };
  return {};
}

function addOverride(overrides, id, found) {
  if (Object.keys(found).length > 0) overrides[id] = { ...overrides[id], ...found };
}

export function parseSounds(text) {
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (!isPlainObject(parsed)) return {};
  const overrides = {};
  for (const id of Object.keys(parsed)) {
    if (isEvent(id)) addOverride(overrides, id, fromPick(parsed[id]));
  }
  if (isPlainObject(parsed.events)) {
    for (const id of Object.keys(parsed.events)) {
      if (isEvent(id)) addOverride(overrides, id, fromEntry(parsed.events[id]));
    }
  }
  return overrides;
}

export function soundFile(event, overrides, manifest) {
  if (!isEvent(event)) return null;
  const base = SOUND_EVENTS[event];
  const mine = overrides?.[event] ?? {};
  if ((mine.on ?? base.on) !== true) return null;
  const key = mine.file ?? base.file;
  const files = manifest?.files;
  if (!isPlainObject(files) || !Object.hasOwn(files, key)) return null;
  const slash = key.indexOf("/");
  return soundPath(key.slice(0, slash), key.slice(slash + 1));
}

export function pickCue(cues) {
  let top = null;
  for (const cue of cues) {
    if (!isEvent(cue)) continue;
    if (top === null || SOUND_EVENTS[cue].priority > SOUND_EVENTS[top].priority) top = cue;
  }
  return top;
}
