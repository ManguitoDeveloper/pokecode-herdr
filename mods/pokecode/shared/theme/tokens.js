import { DEFAULT_FRAMES, DEFAULT_UI_FRAME, parseFrames, resolveFrames } from "./frame-kinds.js";

export const MODES = ["dark", "light"];
export const STYLES = ["glass", "solid", "game"];
const DEFAULT_FRAME = DEFAULT_UI_FRAME;
export const DEFAULT_LOOK = {
  mode: "dark",
  style: "glass",
  frame: DEFAULT_FRAME,
  frames: DEFAULT_FRAMES,
  sound: false,
};
const LEGACY_STYLE = { blur: "glass", tint: "solid" };
const FILL_KEY = { glass: "blur", veil: "tint", solid: "solid", game: "game" };
/** @public */
export const POKECODE_FILE = "pokecode.json";
export const LOOK_FILE = ".look.json";
export const MOD_BASE = "mods/pokecode";
export const SPINNER = "mods/workspace-chrome/spinner.svg";

export const SIZES = Object.freeze({
  radius: {
    drawer: 16,
    input: 14,
    card: 12,
    row: 10,
    control: 8,
    chip: 6,
    hint: 4,
    skin: 4,
    pill: 999,
  },
  space: [4, 8, 12, 16, 20],
  margin: 12,
  band: 34,
  hintChip: 16,
  cursor: { width: 8, height: 12 },
  partySlot: { padX: 12, padY: 8, gap: 6, face: 36, sub: 28 },
  sidebar: { width: 268, rail: 56, header: 44, spaceRow: 46, footerRow: 34 },
  topRow: { height: 52, lights: 54, lightsHeight: 14, logo: 28, gap: 8 },
  titlePill: { pad: 10, logoInset: 2, rowHeight: 16, rowGap: 2, radius: 16 },
  chat: { width: 560, min: 480, max: 760, tabs: 48, context: 40 },
  hud: {
    top: 12,
    height: 36,
    gap: 8,
    target: 32,
    toggle: 36,
    icon: 18,
    dot: 7,
    dotDrop: 3,
    ring: 2,
    ringGap: 4,
    badgePad: 6,
    labelGap: 4,
    labelHeight: 20,
    labelSlack: 48,
  },
  startMenu: { width: 204, row: 30, top: 64, icon: 24 },
  frameGrid: {
    columns: 4,
    cellWidth: 100,
    cellHeight: 64,
    header: 22,
    track: 8,
    trackGap: 4,
    padX: 4,
    padY: 4,
    bottom: 20,
    wheelStep: 32,
    thumbMin: 20,
  },
  frameScene: { height: 210, pad: 8, minColumns: 3 },
  zoomToast: { height: 28, padX: 12, gap: 8 },
  island: {
    width: 336,
    pad: 12,
    gap: 8,
    drop: 4,
    cover: 56,
    side: 36,
    main: 44,
    shuffle: 32,
    clock: 16,
    lines: 2,
  },
  usageCard: { width: 240, height: 148, bottom: 16, right: 16, banner: 76 },
  skin: { corner: 10, choiceWidth: 160, wellMaxHeight: 320 },
  glass: { sidebarFloor: 0.86, chatFloor: 0.92 },
  mascotSlot: [27, 16],
  glyph: { more: [10, 6], mode: [16, 16] },
  hpBar: {
    scale: 2,
    track: 5,
    exp: 4,
    plate: 12,
    digit: 8,
    strip: 1024,
    plateLeft: 60,
    plateRight: 18,
  },
});

export const TEAM = Object.freeze({
  krabby: Object.freeze({ dark: "#f7936a", light: "#a8401a" }),
  amaura: Object.freeze({ dark: "#7fd0ee", light: "#0f6a8f" }),
});

export const TYPE = Object.freeze({
  pixel: { band: 12, footer: 12, menu: 12, label: 12, number: 12, hud: 12, card: 12 },
  small: { hint: 9 },
  body: { text: 14, line: 22, meta: 11.5, hint: 10.5, name: 13.5, composer: 14 },
  mono: { code: 12.5, tool: 12, chip: 10.5, diff: 12, line: 11.5 },
  bandTracking: 0.04,
});

export const MOTION = Object.freeze({
  chatMs: 180,
  chatFadeMs: 120,
  sidebarMs: 160,
  zoomSnapMs: 150,
  zoomWheelMs: 180,
  usageFadeMs: 120,
  zoomToast: Object.freeze({ holdMs: 1200, fadeMs: 160 }),
  island: Object.freeze({
    openMs: 180,
    closeMs: 110,
    graceMs: 250,
    contentDelayMs: 50,
    contentMs: 130,
    intentMs: 100,
  }),
  cursorMs: 800,
  caretFade: Object.freeze({ from: 0.15, to: 1, periodMs: 1000 }),
  cursorSteps: 4,
  pulseMs: 1200,
  pulseRange: [0.5, 1],
  barPulseRange: [0.55, 1],
  spinMs: 900,
  gait: Object.freeze({
    creatureStride: 32,
    trainerStride: 48,
    speeds: Object.freeze([30, 60, 90]),
    creatureCycleMs: 600,
    trainerCycleMs: 800,
  }),
  syncMs: 16,
  stallMs: 250,
  catchupMs: 16,
  wakeMinMs: 16,
  probeMs: 1000,
  coalesceMs: 33,
  stackReach: 40,
  focusMs: 250,
  glassSyncMs: 1,
  fadeFrameMs: 16,
  wipeCloseMs: 110,
  wipeOpenMs: 140,
  dropGlide: Object.freeze({ duration: 200, easing: "ease-out" }),
  restGlide: Object.freeze({ duration: 400, easing: "ease-out" }),
  homeGlide: Object.freeze({ duration: 350, easing: "ease-out" }),
  dialogGlide: Object.freeze({ duration: 260, easing: "ease-out" }),
  liftSpring: Object.freeze({ response: 160, damping: 0.65 }),
  hud: Object.freeze({
    hover: Object.freeze({ duration: 140, easing: "ease-out" }),
    press: Object.freeze({ duration: 80, easing: "ease-out" }),
    leave: Object.freeze({ duration: 120, easing: "ease-out" }),
    reduced: Object.freeze({ duration: 1, easing: "linear" }),
    hoverScale: 1.12,
    pressScale: 0.92,
    reducedScale: 1,
    dotFade: Object.freeze({ duration: 120, easing: "ease-out" }),
    tiltDeg: 8,
  }),
});

const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;

let current = null;

export function parsePokecode(text) {
  if (typeof text !== "string") return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const chrome = parsed?.look?.chrome;
  const sets = chrome?.tokens;
  if (!sets || typeof sets.dark !== "object" || typeof sets.light !== "object") return null;
  return parsed;
}

export function parseLook(text) {
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  const look = {};
  if (MODES.includes(parsed?.mode)) look.mode = parsed.mode;
  const style = parsed?.style ?? LEGACY_STYLE[parsed?.glass];
  if (STYLES.includes(style)) look.style = style;
  const frames = parseFrames({ ...parsed?.frames, ui: parsed?.frame });
  if (Object.keys(frames).length > 0) {
    look.frames = frames;
    if (frames.ui !== undefined) look.frame = frames.ui;
  }
  if (typeof parsed?.sound === "boolean") look.sound = parsed.sound;
  return look;
}

export function setChrome(chrome) {
  current = chrome;
}

export function chromeOf() {
  return current;
}

export function setReduceMotion(reduceMotion) {
  if (current === null) return;
  current = { ...current, reduceMotion };
}

export async function loadPokecode(readText, base = MOD_BASE) {
  const config = parsePokecode(await readText(`${base}/${POKECODE_FILE}`));
  if (!config) return null;
  const stored = parseLook((await readText(`${base}/${LOOK_FILE}`)) ?? "null");
  const chrome = { ...config.look.chrome };
  chrome.mode = stored.mode ?? (MODES.includes(chrome.mode) ? chrome.mode : DEFAULT_LOOK.mode);
  chrome.style =
    stored.style ?? (STYLES.includes(chrome.style) ? chrome.style : DEFAULT_LOOK.style);
  chrome.frames = resolveFrames({ ui: chrome.frame }, stored.frames);
  chrome.frame = chrome.frames.ui;
  chrome.sound = stored.sound ?? chrome.sound === true;
  setChrome(chrome);
  return { chrome, pokecode: config.pokecode ?? {} };
}

export function tokens(mode) {
  return current?.tokens?.[mode] ?? null;
}

export function glassFill(token, style) {
  return token?.[FILL_KEY[style]] ?? token?.tint ?? token;
}

export function tierName(pct) {
  const tiers = current?.tiers ?? [];
  let name = tiers[0]?.[1] ?? null;
  for (const [floor, tier] of tiers) {
    if (pct >= floor) name = tier;
  }
  return name;
}

export function tierColor(pct, table) {
  const name = tierName(pct);
  return table?.[name] ?? null;
}

export function pickFonts(available, wanted = current?.fonts) {
  const have = new Set(available ?? []);
  const first = (list) => (list ?? []).find((family) => have.has(family)) ?? null;
  return {
    pixel: first(wanted?.pixel),
    small: first(wanted?.small) ?? first(wanted?.pixel),
    body: first(wanted?.body),
    mono: first(wanted?.mono),
  };
}

function toRgb(color) {
  const match = HEX.exec(color);
  if (!match) return null;
  const value = parseInt(match[1], 16);
  const alpha = match[2] ? parseInt(match[2], 16) / 255 : 1;
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255, a: alpha };
}

function toHex({ r, g, b, a }) {
  const part = (n) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, "0");
  const tail = a >= 1 ? "" : part(a * 255);
  return `#${part(r)}${part(g)}${part(b)}${tail}`;
}

export function withAlpha(color, alpha) {
  const rgb = toRgb(color);
  if (!rgb) return color;
  return toHex({ ...rgb, a: alpha });
}

export function expandHome(path, home) {
  if (path === "~") return home;
  if (path.startsWith("~/")) return `${home}/${path.slice(2)}`;
  return path;
}
