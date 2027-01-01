import {
  appHome,
  checking,
  fonts as installedFonts,
  readTextFile,
  shared,
  theme as herdrTheme,
} from "herdr";
import { exec, watchFolder } from "../../shared/lib/io/commands.js";
import { STYLES, parseLook as parseStored } from "../../shared/theme/tokens.js";
import { safely } from "../../shared/lib/io/safely.js";
import { parseObject } from "./benchmodel.js";

const POKECODE_DIR = "mods/pokecode";
/** @public */
export const MODES = ["dark", "light"];

const DEFAULT_STYLE = "glass";
const SURFACE_KEY = { glass: "tint", solid: "solid", game: "game" };

const POKECODE_FILE = "pokecode.json";
const LOOK_FILE = ".look.json";
const LOOK_SHARED = "pokecode.look";
const DIFF_FILL_ALPHA = 0.1;

export const LOADING_PULSE = { from: 0.4, to: 1, period: 1200 };

const SYSTEM_MOTION_ARGV = ["read", "com.apple.universalaccess", "reduceMotion"];
const SYSTEM_REFRESH_MS = 5000;

/** @public */
export const FAMILIES = {
  pixel: ["Power Green"],
  small: ["Power Green Small"],
  body: ["Helvetica Neue", "SF Pro Text"],
  mono: ["JetBrains Mono", "SF Mono", "Menlo"],
};

const READING_KEYS = {
  readingT1: "t1",
  readingT2: "t2",
  readingT3: "t3",
  readingGlassChat: "glassChat",
  readingWell: "well",
};

const DARK = {
  t1: "#c0caf5",
  t2: "#a9b1d6",
  t3: "#99a3cc",
  blue: "#7aa2f7",
  amber: "#e0af68",
  red: "#f7768e",
  mint: "#73daca",
  cyan: "#7dcfff",
  krab: "#ef8052",
  onAccent: "#14182a",
  onFill: "#ffffff",
  glassSidebar: { blur: "#161a2ae0", tint: "#161a2aeb", solid: "#161a2a", game: "#171c36" },
  glassChat: { blur: "#1a1e30ed", tint: "#1a1e30f2", solid: "#1a1e30", game: "#1b2140" },
  glassPill: { blur: "#141828e0", tint: "#141828eb", solid: "#141828", game: "#151a32" },
  band: "#c0caf5@0.05",
  raise: "#c0caf5@0.06",
  raise2: "#c0caf5@0.10",
  hover: "#c0caf5@0.08",
  selected: "#7aa2f7@0.16",
  selectedRing: "#7aa2f7@0.34",
  hairline: "#c0caf5@0.10",
  ring: "#c0caf5@0.18",
  keyline: "#080a12@0.80",
  highlight: "#c0caf5@0.22",
  highlightSide: "#c0caf5@0.07",
  well: "#080a14@0.42",
  input: "#080a14@0.72",
  shadow: "#05070e@0.55",
  shadowNear: "#05070e@0.30",
  skinFill: "#f8f8f8",
  skinInk: "#383030",
  skinWell: "#e8e4dc",
  tierBlue: "#7aa2f7",
  tierGreen: "#9ece6a",
  tierBronze: "#c7884a",
  tierSilver: "#b4bccf",
  tierGold: "#e0c060",
};

const LIGHT = {
  t1: "#1f2335",
  t2: "#3b4261",
  t3: "#5b6385",
  blue: "#2e5cd6",
  amber: "#9a5b00",
  red: "#c0344f",
  mint: "#0f7a6b",
  cyan: "#0a6aa1",
  krab: "#b9461c",
  onAccent: "#ffffff",
  onFill: "#ffffff",
  glassSidebar: { blur: "#f6f7fbdb", tint: "#f6f7fbeb", solid: "#f6f7fb", game: "#f3e9d2" },
  glassChat: { blur: "#f8f9fceb", tint: "#f8f9fcf2", solid: "#f8f9fc", game: "#f7efdc" },
  glassPill: { blur: "#f4f5f8db", tint: "#f4f5f8eb", solid: "#f4f5f8", game: "#efe4cb" },
  band: "#1f2335@0.04",
  raise: "#1f2335@0.05",
  raise2: "#1f2335@0.09",
  hover: "#1f2335@0.07",
  selected: "#2e5cd6@0.12",
  selectedRing: "#2e5cd6@0.36",
  hairline: "#1f2335@0.12",
  ring: "#1f2335@0.22",
  keyline: "#8a93b2@0.85",
  highlight: "#ffffff@0.85",
  highlightSide: "#ffffff@0.40",
  well: "#e8ebf3@0.90",
  input: "#ffffff@0.85",
  shadow: "#1f2335@0.18",
  shadowNear: "#1f2335@0.10",
  skinFill: "#f8f8f8",
  skinInk: "#383030",
  skinWell: "#e8e4dc",
  tierBlue: "#2e5cd6",
  tierGreen: "#3f8f2f",
  tierBronze: "#a0612a",
  tierSilver: "#7b8499",
  tierGold: "#a8861a",
};

/** @public */
export const DEFAULT_TABLES = { dark: DARK, light: LIGHT };

const COLOR = /^#([0-9a-f]{6})([0-9a-f]{2})?(?:@(\d*\.?\d+))?$/i;

function byte(value) {
  return Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, "0");
}

export function parseColor(text) {
  if (typeof text !== "string") return null;
  const match = COLOR.exec(text.trim());
  if (!match) return null;
  const [, rgb, alphaHex, alphaText] = match;
  if (alphaHex !== undefined && alphaText !== undefined) return null;
  let a = 1;
  if (alphaHex !== undefined) a = parseInt(alphaHex, 16) / 255;
  if (alphaText !== undefined) a = Number(alphaText);
  if (a < 0 || a > 1) return null;
  return {
    r: parseInt(rgb.slice(0, 2), 16),
    g: parseInt(rgb.slice(2, 4), 16),
    b: parseInt(rgb.slice(4, 6), 16),
    a,
  };
}

export function toHex({ r, g, b, a }) {
  const base = `#${byte(r)}${byte(g)}${byte(b)}`;
  if (a >= 1) return base;
  return `${base}${byte(a * 255)}`;
}

export function withAlpha(color, alpha) {
  const base = parseColor(color);
  if (!base) return color;
  return toHex({ ...base, a: alpha });
}

/** @public */
export function composite(top, bottom) {
  const fore = parseColor(top);
  const back = parseColor(bottom);
  if (!fore || !back) return top;
  const a = fore.a + back.a * (1 - fore.a);
  if (a === 0) return toHex({ r: 0, g: 0, b: 0, a: 0 });
  const mix = (f, b) => (f * fore.a + b * back.a * (1 - fore.a)) / a;
  return toHex({ r: mix(fore.r, back.r), g: mix(fore.g, back.g), b: mix(fore.b, back.b), a });
}

/** @public */
export function normalizeColor(value, style = DEFAULT_STYLE) {
  if (typeof value === "string") {
    const parsed = parseColor(value);
    if (!parsed) return null;
    return toHex(parsed);
  }
  if (!value || typeof value !== "object") return null;
  return normalizeColor(value[SURFACE_KEY[style]]);
}

function resolveTable(defaults, overrides, style) {
  const table = {};
  const keys = new Set([...Object.keys(defaults), ...Object.keys(overrides ?? {})]);
  for (const key of keys) {
    const color = normalizeColor(overrides?.[key], style) ?? normalizeColor(defaults[key], style);
    if (color !== null) table[key] = color;
  }
  return table;
}

/** @public */
export function resolveTables(overrides, style = DEFAULT_STYLE) {
  const tables = {};
  for (const mode of MODES)
    tables[mode] = resolveTable(DEFAULT_TABLES[mode], overrides?.[mode], style);
  return tables;
}

function derivedTokens(table) {
  return {
    diffAdd: withAlpha(table.mint, DIFF_FILL_ALPHA),
    diffDel: withAlpha(table.red, DIFF_FILL_ALPHA),
    checkerA: table.glassChat,
    checkerB: composite(table.raise2, table.glassChat),
  };
}

function readingTable(tables, mode, mixed) {
  if (mode === "light" && mixed) return tables.dark;
  return tables[mode];
}

export function resolveTokens(tables, mode, mixed = false) {
  let safe = mode;
  if (!MODES.includes(safe)) safe = "dark";
  const table = tables[safe];
  const reading = readingTable(tables, safe, mixed);
  const tokens = { ...table, ...derivedTokens(table) };
  for (const [name, key] of Object.entries(READING_KEYS)) tokens[name] = reading[key];
  return tokens;
}

/** @public */
export function syntaxColors(colors) {
  return {
    keyword: colors.ansi5,
    string: colors.ansi2,
    comment: colors.dim,
    function: colors.ansi4,
    type: colors.ansi3,
    number: colors.ansi1,
    constant: colors.ansi6,
    variable: colors.foreground,
    operator: colors.ansi6,
    punctuation: colors.muted,
    boolean: colors.ansi1,
    "string.escape": colors.ansi6,
  };
}

export function pickFonts(installed, families = FAMILIES) {
  const pick = (names) => (names ?? []).find((name) => installed.includes(name)) ?? null;
  return {
    pixel: pick(families.pixel),
    small: pick(families.small),
    body: pick(families.body),
    mono: pick(families.mono),
  };
}

function modeOf(value) {
  if (MODES.includes(value)) return value;
  return null;
}

function styleOf(value) {
  if (STYLES.includes(value)) return value;
  return null;
}

function resolveFamilies(listed) {
  const families = {};
  for (const [key, fallback] of Object.entries(FAMILIES)) {
    const names = listed?.[key];
    const valid =
      Array.isArray(names) && names.length > 0 && names.every((name) => typeof name === "string");
    families[key] = fallback;
    if (valid) families[key] = names;
  }
  return families;
}

/** @public */
export function parseLook(configText, stateText) {
  const chrome = parseObject(configText)?.look?.chrome;
  return {
    tables: resolveTables(chrome?.tokens),
    overrides: chrome?.tokens,
    families: resolveFamilies(chrome?.fonts),
    configMode: modeOf(chrome?.mode),
    storedMode: modeOf(parseObject(stateText)?.mode),
    configStyle: styleOf(chrome?.style),
    storedStyle: parseStored(stateText ?? "null").style ?? null,
    storedPaper: parseStored(stateText ?? "null").frames?.paper ?? null,
    reduceMotion: chrome?.reduceMotion === true,
  };
}

/** @public */
export function touchesLook(paths, root) {
  const files = [`${root}/${POKECODE_FILE}`, `${root}/${LOOK_FILE}`];
  return paths.some((path) => path === root || files.includes(path));
}

async function readText(path) {
  try {
    return await readTextFile(path);
  } catch {
    return null;
  }
}

export class Look {
  constructor({ dir = POKECODE_DIR } = {}) {
    this.dir = dir;
    this.version = 0;
    this.cache = null;
    this.watching = null;
    this.stopped = false;
    this.system = false;
    this.systemBusy = false;
    this.systemAt = 0;
    this.apply(parseLook(null, null));
  }

  apply(look) {
    this.tables = look.tables;
    this.overrides = look.overrides;
    this.configStyle = look.configStyle;
    this.storedStyle = look.storedStyle;
    this.storedPaper = look.storedPaper;
    this.families = look.families;
    this.configMode = look.configMode;
    this.storedMode = look.storedMode;
    this.reduce = look.reduceMotion;
    this.version += 1;
  }

  root() {
    return `${appHome()}/${this.dir}`;
  }

  async load() {
    const root = this.root();
    const configText = await readText(`${root}/${POKECODE_FILE}`);
    const stateText = await readText(`${root}/${LOOK_FILE}`);
    this.apply(parseLook(configText, stateText));
  }

  async refreshSystem(now = Date.now()) {
    if (this.systemBusy || now - this.systemAt < SYSTEM_REFRESH_MS) return;
    this.systemBusy = true;
    this.systemAt = now;
    try {
      const result = await exec("/usr/bin/defaults", SYSTEM_MOTION_ARGV);
      this.system = result.code === 0 && result.stdout.trim() === "1";
    } catch {
      this.system = false;
    } finally {
      this.systemBusy = false;
    }
  }

  onLook(cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      await this.refreshSystem();
      await this.load();
      cx.notify();
      await this.follow(cx);
    });
  }

  async follow(cx) {
    const root = this.root();
    while (!this.stopped) {
      this.watching = watchFolder(root);
      const paths = await this.watching;
      if (paths.length === 0) return;
      if (touchesLook(paths, root)) {
        await safely("theme", () => this.load());
        cx.notify();
      }
    }
  }

  stop() {
    this.stopped = true;
    this.watching?.cancel();
  }

  mode() {
    /** @type {any} */
    const live = shared(LOOK_SHARED);
    if (MODES.includes(live?.mode)) return live.mode;
    return this.storedMode ?? this.configMode ?? "dark";
  }

  style() {
    /** @type {any} */
    const live = shared(LOOK_SHARED);
    if (STYLES.includes(live?.style)) return live.style;
    return this.storedStyle ?? this.configStyle ?? DEFAULT_STYLE;
  }

  paper() {
    /** @type {{ frames?: { paper?: string } } | null} */
    const live = shared(LOOK_SHARED);
    return live?.frames?.paper ?? this.storedPaper ?? "none";
  }

  mixed() {
    return shared(LOOK_SHARED)?.mixed === true;
  }

  tokens() {
    const mode = this.mode();
    const mixed = this.mixed();
    const style = this.style();
    const key = `${mode}:${mixed}:${style}:${this.version}`;
    if (this.cache?.key !== key)
      this.cache = { key, value: resolveTokens(resolveTables(this.overrides, style), mode, mixed) };
    return this.cache.value;
  }

  syntaxColors() {
    return syntaxColors(herdrTheme());
  }

  themeKey() {
    const colors = herdrTheme() ?? {};
    return `${colors.foreground}:${colors.background}:${this.paper()}`;
  }

  fonts() {
    return pickFonts(installedFonts(), this.families);
  }

  reduceMotion() {
    return this.reduce || this.system;
  }
}
