import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, readTextFile } from "herdr";
import { pulsing } from "../../shared/ui/pulse.js";
import { safely } from "../../shared/lib/io/safely.js";
import { BENCH_CACHE, BENCH_TOOLS } from "./benchmodel.js";
import { pressed, typed } from "./chrome.js";
import { LOADING_PULSE } from "./theme.js";
import { IMAGE_TYPES, cacheKey } from "./gallerymodel.js";
import { makeDisplayCopy, parseSipsSize, sizeArgv } from "./media.js";

const HEADER_HEIGHT = 32;

/** @public */
export const DEFAULT_LIMITS = {
  maxEditable: 409600,
  maxRead: 1048576,
  maxCat: 8388608,
  maxImage: 52428800,
};

const STAT = "/usr/bin/stat";
const CAT = "/bin/cat";
const MKDIR = "/bin/mkdir";
const TEST = "/bin/test";
const REALPATH = "/bin/realpath";
const CAT_TIMEOUT_MS = 60000;
const UNITS = ["B", "KB", "MB", "GB"];
const FORMAT_NAMES = { jpg: "JPEG", jpeg: "JPEG" };

function limit(value, fallback) {
  if (Number.isFinite(value) && value > 0) return value;
  return fallback;
}

export function viewerLimits(config) {
  return {
    maxEditable: limit(config?.editor?.maxEditableBytes, DEFAULT_LIMITS.maxEditable),
    maxRead: limit(config?.editor?.maxReadBytes, DEFAULT_LIMITS.maxRead),
    maxCat: limit(config?.editor?.maxCatBytes, DEFAULT_LIMITS.maxCat),
    maxImage: limit(config?.gallery?.maxBytes, DEFAULT_LIMITS.maxImage),
  };
}

export function rootFor(host, path) {
  return host.store?.repoOf?.(path)?.root ?? null;
}

export function baseName(path) {
  return String(path ?? "").slice(String(path ?? "").lastIndexOf("/") + 1);
}

export function dirName(path) {
  const text = String(path ?? "");
  const slash = text.lastIndexOf("/");
  if (slash <= 0) return "/";
  return text.slice(0, slash);
}

export function extensionOf(path) {
  const name = baseName(path).toLowerCase();
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot + 1);
}

export function normalisePath(path) {
  const parts = [];
  for (const part of String(path ?? "").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return `/${parts.join("/")}`;
}

export function isInside(path, root) {
  if (typeof path !== "string" || typeof root !== "string" || root === "") return false;
  const base = root.replace(/\/+$/, "");
  return path === base || path.startsWith(`${base}/`);
}

export function displayPath(path, root) {
  if (isInside(path, root) && path !== root) return path.slice(root.replace(/\/+$/, "").length + 1);
  return path;
}

const WEB_URL = /^https?:\/\/[^\s/]+\S*$/i;
const MAX_URL_LENGTH = 2000;

export function webUrl(url) {
  if (typeof url !== "string" || url.length > MAX_URL_LENGTH || !WEB_URL.test(url)) return null;
  return url;
}

export function formatBytes(bytes) {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  if (unit === 0) return `${value} B`;
  return `${value.toFixed(1)} ${UNITS[unit]}`;
}

/** @public */
export function formatName(path) {
  const ext = extensionOf(path);
  return FORMAT_NAMES[ext] ?? ext.toUpperCase();
}

export function countLines(text) {
  if (text === "") return 0;
  const lines = text.split("\n").length;
  if (text.endsWith("\n")) return lines - 1;
  return lines;
}

export function plural(count, noun) {
  if (count === 1) return `${count} ${noun}`;
  return `${count} ${noun}s`;
}

export function pluralLines(count) {
  if (count === 1) return "1 line";
  return `${count.toLocaleString("en-US")} lines`;
}

export function toolsRoot() {
  return `${appHome()}/${BENCH_TOOLS}`;
}

export function toolsDir() {
  return `${toolsRoot()}/media`;
}

export function cacheRoot() {
  return `${appHome()}/${BENCH_CACHE}`;
}

export function homeRelative(path) {
  const prefix = `${appHome()}/`;
  if (path.startsWith(prefix)) return path.slice(prefix.length);
  return path;
}

export async function runArgv(exec, argv, options = {}) {
  try {
    return await exec(argv[0], argv.slice(1), options);
  } catch {
    return null;
  }
}

function statArgv(path) {
  return [STAT, "-L", "-f", "%z %m %HT", path];
}

/** @public */
export function parseStat(stdout) {
  const found = /^(\d+) (\d+) (.+)$/.exec(String(stdout ?? "").trim());
  if (!found) return null;
  return { size: Number(found[1]), mtime: Number(found[2]), regular: found[3] === "Regular File" };
}

async function statFile(exec, path) {
  const result = await runArgv(exec, statArgv(path));
  if (result === null || result.code !== 0) return null;
  return parseStat(result.stdout);
}

export async function realPath(exec, path) {
  const result = await runArgv(exec, [REALPATH, path]);
  if (result === null || result.code !== 0) return null;
  const resolved = result.stdout.trim();
  if (resolved === "") return null;
  return resolved;
}

async function readLarge(exec, path) {
  const result = await runArgv(exec, [CAT, path], { timeout: CAT_TIMEOUT_MS });
  if (result === null || result.code !== 0) return null;
  return result.stdout;
}

export async function loadText({ exec, path, cap, limits, readText = readTextFile }) {
  const stat = await statFile(exec, path);
  if (stat === null) return { kind: "missing" };
  if (!stat.regular) return { kind: "error", bytes: stat.size };
  if (stat.size > cap) return { kind: "large", bytes: stat.size };
  const large = stat.size > limits.maxRead;
  let text = null;
  try {
    if (!large) text = await readText(path);
    if (large) text = await readLarge(exec, path);
  } catch {
    return { kind: "error", bytes: stat.size };
  }
  if (text === null && large) return { kind: "error", bytes: stat.size };
  if (text === null) return { kind: "missing" };
  if (text.includes("\0")) return { kind: "binary", bytes: stat.size };
  return { kind: "text", text, bytes: stat.size, mtime: stat.mtime };
}

export async function ensureCache(exec, sub) {
  const root = cacheRoot();
  const first = await runArgv(exec, [MKDIR, "-p", "-m", "700", root]);
  if (first === null || first.code !== 0) return null;
  const second = await runArgv(exec, [MKDIR, "-p", "-m", "700", `${root}/${sub}`]);
  if (second === null || second.code !== 0) return null;
  return `${root}/${sub}`;
}

async function fileExists(exec, path) {
  const result = await runArgv(exec, [TEST, "-f", path]);
  return result !== null && result.code === 0;
}

async function measureImage(exec, path) {
  const argv = sizeArgv(path);
  const result = await runArgv(exec, argv);
  if (result === null || result.code !== 0) return null;
  return parseSipsSize(result.stdout);
}

export async function stageImage({ exec, source, limits }) {
  if (!IMAGE_TYPES.includes(extensionOf(source))) return { ok: false, reason: "type" };
  const stat = await statFile(exec, source);
  if (stat === null || !stat.regular) return { ok: false, reason: "missing" };
  if (stat.size > limits.maxImage) return { ok: false, reason: "large", bytes: stat.size };
  const dir = await ensureCache(exec, "stage");
  if (dir === null) return { ok: false, reason: "cache" };
  const out = `${dir}/${cacheKey({ path: source, mtime: stat.mtime * 1000, size: stat.size })}.png`;
  if (!(await fileExists(exec, out)) && (await makeDisplayCopy(exec, source, out)) === null) {
    return { ok: false, reason: "decode" };
  }
  const display = await measureImage(exec, out);
  if (display === null) return { ok: false, reason: "decode" };
  const size = (await measureImage(exec, source)) ?? display;
  return {
    ok: true,
    path: out,
    url: homeRelative(out),
    display,
    size,
    bytes: stat.size,
    format: formatName(source),
  };
}

export function fileFollower({ watch, path }) {
  const state = { stopped: false, current: null };
  const folder = dirName(path);
  const run = async (onChange) => {
    try {
      while (!state.stopped) {
        state.current = watch(folder);
        const changed = await state.current;
        if (changed.length === 0) return;
        if (changed.includes(folder) || changed.includes(path)) await safely("file", onChange);
      }
    } catch {
      state.stopped = true;
    }
  };
  const stop = () => {
    state.stopped = true;
    state.current?.cancel();
  };
  return { run, stop };
}

function chip(tokens, fonts, item) {
  return typed(div(), fonts.mono, 11, tokens.t3)
    .h(18)
    .px(6)
    .flex_none()
    .flex()
    .items_center()
    .rounded(5)
    .when(!item.outline, (el) => el.bg(tokens.raise2))
    .when(item.outline, (el) => el.border(1).border_color(tokens.hairline))
    .child(item.label);
}

export function actionButton(tokens, fonts, action) {
  let fill = tokens.raise2;
  if (action.active) fill = tokens.selected;
  let ink = tokens.t1;
  if (action.disabled) ink = tokens.t3;
  return typed(div(), fonts.body, 12, ink)
    .id(action.id)
    .h(22)
    .px(8)
    .flex_none()
    .flex()
    .items_center()
    .rounded(6)
    .bg(fill)
    .when(!action.disabled, (el) =>
      el
        .cursor_pointer()
        .hover((state) => state.bg(tokens.hover))
        .on_mouse_down("left", pressed(action.run))
    )
    .child(action.label);
}

const NOTICES = {
  missing: { title: "File not found", body: "This file no longer exists on disk." },
  error: {
    title: "Cannot read this file",
    body: "It is not a regular file or could not be opened.",
  },
  binary: { title: "Binary file", body: "There is no text preview for binary files." },
  large: { title: "File too large to preview", body: "Open it in VS Code to read it." },
  empty: { title: "Empty file", body: "There is nothing in this file yet." },
};

export function noticeFor(kind, bytes) {
  const notice = NOTICES[kind] ?? NOTICES.error;
  if (kind === "large" && bytes !== undefined)
    return { ...notice, body: `${formatBytes(bytes)}. ${notice.body}` };
  return notice;
}

const MONO_GLYPH_WIDTH = 7.2;
const HEADER_SIDE = 24;
const HEADER_GAP = 8;
const CHIP_SIDE = 12;
const ACTION_SIDE = 16;
const ACTION_GLYPH_WIDTH = 6.6;

/** @public */
export function tailPath(path, chars) {
  const glyphs = [...path];
  const slash = path.lastIndexOf("/");
  if (glyphs.length <= chars || slash < 0) return path;
  const nameLength = [...path.slice(slash + 1)].length;
  const keep = Math.min(glyphs.length - 1, Math.max(chars - 1, nameLength + 1));
  const tail = glyphs.slice(glyphs.length - keep).join("");
  const cut = tail.indexOf("/");
  if (cut > 0) return `…${tail.slice(cut)}`;
  return `…${tail}`;
}

/** @public */
export function pathRoom(width, chips, actions) {
  const chipsWidth = chips.reduce(
    (sum, item) => sum + CHIP_SIDE + [...item.label].length * MONO_GLYPH_WIDTH,
    0
  );
  const actionsWidth = actions.reduce(
    (sum, item) => sum + ACTION_SIDE + [...item.label].length * ACTION_GLYPH_WIDTH,
    0
  );
  const gaps = (chips.length + actions.length) * HEADER_GAP;
  return Math.max(
    8,
    Math.floor((width - HEADER_SIDE - gaps - chipsWidth - actionsWidth) / MONO_GLYPH_WIDTH)
  );
}

export function viewerHeader(tokens, fonts, { title, chips = [], actions = [], width = null }) {
  let shown = title;
  if (width !== null) shown = tailPath(title, pathRoom(width, chips, actions));
  return h_flex()
    .h(HEADER_HEIGHT)
    .w_full()
    .flex_none()
    .items_center()
    .gap(HEADER_GAP)
    .px(12)
    .bg(tokens.raise)
    .border_b(1)
    .border_color(tokens.hairline)
    .child(typed(div(), fonts.mono, 12, tokens.t2).flex_1().min_w(0).truncate().child(shown))
    .children(chips.map((item) => chip(tokens, fonts, item)))
    .children(actions.map((action) => actionButton(tokens, fonts, action)));
}

export function panelHeader(tokens, fonts, panel) {
  return viewerHeader(tokens, fonts, {
    title: displayPath(panel.path, panel.root),
    chips: panel.chips(),
    actions: panel.actions(),
    width: panel.width ?? null,
  });
}

export function noticeView(tokens, fonts, { title, body, actions = [] }) {
  return v_flex()
    .flex_1()
    .min_h(0)
    .items_center()
    .justify_center()
    .gap(10)
    .p(24)
    .child(typed(div(), fonts.pixel, 12, tokens.t1).child(title))
    .child(typed(div(), fonts.body, 13, tokens.t2).max_w(420).text_center().child(body))
    .when(actions.length > 0, (el) =>
      el.child(
        h_flex()
          .gap(8)
          .mt(4)
          .children(actions.map((action) => actionButton(tokens, fonts, action)))
      )
    );
}

export function loadingView(tokens, fonts, label, reduceMotion) {
  return v_flex()
    .flex_1()
    .min_h(0)
    .items_center()
    .justify_center()
    .child(
      typed(div(), fonts.pixel, 12, tokens.t3)
        .when(!reduceMotion, (el) => pulsing(el, LOADING_PULSE))
        .child(label)
    );
}
