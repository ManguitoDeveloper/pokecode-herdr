import { isChoice, resolveFrames } from "../../../shared/theme/frame-kinds.js";
import { followLook } from "../utils/appearance.js";
import {
  DEFAULT_LOOK,
  LOOK_FILE,
  MODES,
  MOD_BASE,
  STYLES,
  chromeOf,
  parseLook,
} from "../../../shared/theme/tokens.js";

export const LOOK_SHARED_KEY = "pokecode.look";
export const THEME_WAIT_MS = 500;
export const THEME_POLL_MS = 50;

const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i;
const BRIGHT = 0.5;
const WEIGHTS = [0.2126, 0.7152, 0.0722];

function nextOf(value, list) {
  return list[(list.indexOf(value) + 1) % list.length];
}

function storedDefaults(chrome) {
  const own = parseLook(
    JSON.stringify({
      mode: chrome?.mode,
      style: chrome?.style,
      frame: chrome?.frame,
      frames: chrome?.frames,
      sound: chrome?.sound,
    })
  );
  return withFrames({ ...DEFAULT_LOOK, ...own });
}

function withFrames(look) {
  const frames = resolveFrames(look.frames);
  return { ...look, frames, frame: frames.ui };
}

export async function readLook(readText, base = MOD_BASE) {
  const text = await readText(`${base}/${LOOK_FILE}`);
  const stored = parseLook(text ?? "null");
  const defaults = storedDefaults(chromeOf());
  return withFrames({ ...defaults, ...stored, frames: { ...defaults.frames, ...stored.frames } });
}

function ownFrames(look) {
  return Object.fromEntries(Object.entries(look.frames).filter(([kind]) => kind !== "ui"));
}

export async function saveLook(look, deps) {
  if (deps.unread) return false;
  const path = `${deps.base ?? MOD_BASE}/${LOOK_FILE}`;
  const text = `${JSON.stringify({ mode: look.mode, style: look.style, frame: look.frames.ui, frames: ownFrames(look), sound: look.sound })}\n`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await deps.writeText(path, text, await deps.readText(path));
      return true;
    } catch {}
  }
  return false;
}

export function announceLook(look, deps) {
  const seq = (deps.shared(LOOK_SHARED_KEY)?.seq ?? 0) + 1;
  deps.setShared(LOOK_SHARED_KEY, {
    mode: look.mode,
    style: look.style,
    frame: look.frames.ui,
    frames: look.frames,
    seq,
  });
  return seq;
}

async function change(look, patch, deps) {
  const next = withFrames({ ...look, ...patch });
  await saveLook(next, deps);
  if (!deps.unread) announceLook(next, deps);
  return next;
}

function brightness(color) {
  const match = HEX_COLOR.exec(color ?? "");
  if (!match) return null;
  return match
    .slice(1, 4)
    .reduce((sum, part, at) => sum + (parseInt(part, 16) / 255) * WEIGHTS[at], 0);
}

function follows(mode, foreground) {
  const level = brightness(foreground);
  if (level === null) return true;
  if (mode === "dark") return level >= BRIGHT;
  return level < BRIGHT;
}

async function themeFollows(mode, deps, budget) {
  for (let waited = 0; waited < budget; waited += THEME_POLL_MS) {
    const { foreground } = deps.theme();
    if (follows(mode, foreground)) return true;
    await deps.sleep(THEME_POLL_MS);
  }
  const { foreground } = deps.theme();
  return follows(mode, foreground);
}

export async function toggleMode(look, deps) {
  const next = await change(look, { mode: nextOf(look.mode, MODES) }, deps);
  await followLook(next.mode, deps);
  const budget = deps.readOnlyHerdr ? 0 : THEME_WAIT_MS;
  const followed = await themeFollows(next.mode, deps, budget);
  return { look: next, mixed: next.mode === "light" && !followed };
}

export async function cycleStyle(look, deps) {
  return { look: await change(look, { style: nextOf(look.style, STYLES) }, deps) };
}

export async function chooseFrame(look, deps, { kind, id }) {
  if (!isChoice(kind, id)) return { look };
  return { look: await change(look, { frames: { ...look.frames, [kind]: id } }, deps) };
}

export async function toggleSound(look, deps) {
  return { look: await change(look, { sound: !look.sound }, deps) };
}
