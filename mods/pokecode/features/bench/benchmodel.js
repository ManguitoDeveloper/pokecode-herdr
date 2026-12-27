import { modPath } from "../../shared/assets/assets.js";
import * as splitmodel from "./splitmodel.js";

export const VIEWS = ["explorer", "scm", "gallery", "github", "containers"];
/** @public */
export const OPEN_KINDS = [
  "diff",
  "code",
  "markdown",
  "image",
  "graph",
  "problems",
  "pr",
  "view",
  "gone",
];
/** @public */
export const OPEN_SIDES = ["staged", "unstaged", "untracked", "commit"];
const SPLIT_DIRECTIONS = ["right", "down"];
const MIN_EDITOR_WIDTH = 240;
export const SAVE_DELAY_MS = 2000;
export const STORAGE_KEY = "pokecode-bench.state";
export const BENCH_CONFIG = modPath("bench.json");
export const BENCH_CACHE = modPath(".cache/bench");
export const BENCH_TOOLS = modPath("tools");

export const VIEW_META = {
  explorer: { title: "Explorer", icon: "folder" },
  scm: { title: "Source Control", icon: "folder-git" },
  gallery: { title: "Gallery", icon: "folder-images" },
  github: { title: "Pull Requests", icon: "folder-github" },
  containers: { title: "Containers", icon: "folder-docker" },
};

/** @public */
export const COMMANDS = [
  ...VIEWS,
  "closetab",
  "save",
  "goto",
  "find",
  "split-right",
  "split-down",
  "group-1",
  "group-2",
  "group-3",
  "tab-prev",
  "tab-next",
  "view-prev",
  "view-next",
  "sidebar",
];

const DEFAULT_CONFIG = {
  workspaceRoot: "",
  pokecodeDir: "mods/pokecode",
  readOnlyRepos: [],
  window: { viewWidth: 300, viewMinWidth: 220, viewMaxWidth: 480 },
  gallery: { types: ["png", "jpg", "jpeg", "gif", "webp", "heic", "tiff", "bmp", "svg"] },
  editor: { externalEditor: { argv: ["code", "-g"], appName: "Visual Studio Code" } },
};

const CONTROL = /[\x00-\x1f\x7f]/;
const MARKDOWN_TYPES = ["md", "markdown", "mdx"];
const DIFF_SIDES_BY_GROUP = {
  unstaged: "unstaged",
  untracked: "untracked",
  conflict: "unstaged",
  staged: "staged",
};
const SIDE_ORDER = ["unstaged", "untracked", "staged"];

export function parseObject(text) {
  if (typeof text !== "string") return null;
  try {
    const value = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
    return null;
  } catch {
    return null;
  }
}

function objectOf(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  return {};
}

export function resolveConfig(text) {
  const parsed = parseObject(text) ?? {};
  const config = { ...DEFAULT_CONFIG, ...parsed };
  config.window = { ...DEFAULT_CONFIG.window, ...objectOf(parsed.window) };
  config.gallery = { ...DEFAULT_CONFIG.gallery, ...objectOf(parsed.gallery) };
  config.editor = { ...DEFAULT_CONFIG.editor, ...objectOf(parsed.editor) };
  if (typeof config.pokecodeDir !== "string" || config.pokecodeDir.length === 0)
    config.pokecodeDir = DEFAULT_CONFIG.pokecodeDir;
  return config;
}

export function nextIn(list, current, step) {
  const index = list.indexOf(current);
  if (index < 0) return list[0];
  return list[(index + step + list.length) % list.length];
}

export function clampViewWidth(width, config, total = null) {
  const { viewMinWidth, viewMaxWidth } = config.window;
  let ceiling = viewMaxWidth;
  if (total !== null) ceiling = Math.min(ceiling, total - MIN_EDITOR_WIDTH);
  return Math.round(Math.max(viewMinWidth, Math.min(ceiling, width)));
}

export function isNarrow(size, viewWidth) {
  if (!size) return false;
  return size.width < viewWidth + MIN_EDITOR_WIDTH;
}

export function parseCommand(name) {
  if (!COMMANDS.includes(name)) return null;
  if (VIEWS.includes(name)) return { type: "view", view: name };
  if (name.startsWith("group-"))
    return { type: "group", index: Number(name.slice("group-".length)) - 1 };
  return { type: name };
}

function cleanText(value) {
  return typeof value === "string" && value.length > 0 && !CONTROL.test(value);
}

function positive(value) {
  return Number.isInteger(value) && value > 0;
}

/** @public */
export function normalizeRequest(raw) {
  if (!raw || typeof raw !== "object" || !OPEN_KINDS.includes(raw.kind)) return null;
  const request = { kind: raw.kind };
  for (const field of ["path", "repoId", "rev", "view"]) {
    if (cleanText(raw[field])) request[field] = raw[field];
  }
  if (OPEN_SIDES.includes(raw.side)) request.side = raw.side;
  if (positive(raw.line)) request.line = raw.line;
  if (positive(raw.col)) request.col = raw.col;
  if (raw.preview === true) request.preview = true;
  if (SPLIT_DIRECTIONS.includes(raw.split)) request.split = raw.split;
  if (request.kind === "view" && !VIEWS.includes(request.view)) return null;
  return request;
}

export function tabKey(request) {
  return [
    request.kind,
    request.view ?? "",
    request.repoId ?? "",
    request.path ?? "",
    request.side ?? "",
    request.rev ?? "",
  ].join("|");
}

export function basename(path) {
  if (typeof path !== "string") return "";
  const parts = path.split("/").filter((part) => part.length > 0);
  return parts[parts.length - 1] ?? "";
}

export function dirname(path) {
  const index = path.lastIndexOf("/");
  if (index <= 0) return "/";
  return path.slice(0, index);
}

/** @public */
export function extensionOf(path) {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot + 1).toLowerCase();
}

const DIFF_SUFFIX = {
  staged: "staged",
  unstaged: "working tree",
  untracked: "new",
};

const TITLES = {
  view: (request) => VIEW_META[request.view].title,
  graph: () => "Graph",
  problems: () => "Problems",
  pr: (request) => basename(request.path) || "Pull request",
  gone: (request) => basename(request.path) || "Missing file",
  diff: (request) => {
    const name = basename(request.path);
    if (request.side === "commit") return `${name} (${(request.rev ?? "").slice(0, 7)})`;
    return `${name} (${DIFF_SUFFIX[request.side] ?? "diff"})`;
  },
};

export function tabTitle(request) {
  const build = TITLES[request.kind];
  if (build) return build(request);
  return basename(request.path) || request.kind;
}

export function absolutePath(request, repos = []) {
  const { path } = request;
  if (typeof path !== "string") return null;
  if (path.startsWith("/")) return path;
  const repo = repos.find((entry) => entry.id === request.repoId);
  if (!repo) return null;
  return `${repo.root}/${path}`;
}

export function editorArgv(config, path, line = null, col = null) {
  if (!cleanText(path) || !path.startsWith("/")) return null;
  const { argv } = config.editor.externalEditor;
  let target = path;
  if (line !== null) target = `${path}:${line}`;
  if (line !== null && col !== null) target = `${path}:${line}:${col}`;
  return [...argv, target];
}

export function editorFallbackArgv(config, path) {
  if (!cleanText(path) || !path.startsWith("/")) return null;
  return ["open", "-a", config.editor.externalEditor.appName, path];
}

export function viewKindFor(path, config) {
  const extension = extensionOf(path);
  if (MARKDOWN_TYPES.includes(extension)) return "markdown";
  if (config.gallery.types.includes(extension)) return "image";
  return "code";
}

const FILE_KINDS = ["code", "markdown", "image", "diff"];

export function filePathOf(request) {
  if (!request || !FILE_KINDS.includes(request.kind) || !isSafeOpenPath(request.path)) return null;
  return request.path;
}

export function isSafeOpenPath(path) {
  return cleanText(path) && path.startsWith("/");
}

export function changedSide(repo, path) {
  if (!repo || !Array.isArray(repo.files) || typeof repo.root !== "string") return null;
  const prefix = `${repo.root}/`;
  if (!path.startsWith(prefix)) return null;
  const relative = path.slice(prefix.length);
  const sides = repo.files
    .filter((file) => file.path === relative)
    .map((file) => DIFF_SIDES_BY_GROUP[file.group]);
  return SIDE_ORDER.find((side) => sides.includes(side)) ?? null;
}

const EXPLICIT_VIEWERS = ["markdown", "image"];

export function planOpen(raw, facts, config) {
  if (!raw || !isSafeOpenPath(raw.path)) return null;
  const base = { path: raw.path };
  if (positive(raw.line)) base.line = raw.line;
  if (facts.repo) base.repoId = facts.repo.id;
  if (!facts.exists) {
    const gone = { ...base, kind: "gone" };
    if (facts.lastCommit) gone.rev = facts.lastCommit;
    return gone;
  }
  if (EXPLICIT_VIEWERS.includes(raw.kind)) return { ...base, kind: raw.kind };
  if (facts.side) return { ...base, kind: "diff", side: facts.side };
  return { ...base, kind: viewKindFor(raw.path, config) };
}

export class Inbox {
  constructor() {
    this.items = [];
    this.waiting = null;
  }

  post(item) {
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve(item);
      return;
    }
    this.items.push(item);
  }

  next() {
    if (this.items.length > 0) return Promise.resolve(this.items.shift());
    return new Promise((resolve) => {
      this.waiting = resolve;
    });
  }
}

function keysOf(state) {
  return state.groups.flatMap((group) => group.tabs);
}

function groupIndexOf(state, key) {
  return state.groups.findIndex((group) => group.tabs.includes(key));
}

export function activeOf(group) {
  const { active, tabs } = group;
  if (typeof active === "number") return tabs[active] ?? null;
  return active ?? null;
}

function stateOf(result, fallback) {
  if (result && Array.isArray(result.groups)) return result;
  if (result && result.state && Array.isArray(result.state.groups)) return result.state;
  return fallback;
}

function messageOf(result) {
  if (result && typeof result.message === "string") return result.message;
  return null;
}

function listOf(value) {
  if (Array.isArray(value)) return value;
  return [];
}

export class Tabs {
  constructor(ops = splitmodel) {
    this.ops = ops;
    this.state = ops.emptyState();
    this.requests = new Map();
    this.previews = new Set();
    this.dirty = new Set();
    this.removed = [];
  }

  run(name, ...args) {
    const result = this.ops[name](this.state, ...args);
    this.state = stateOf(result, this.state);
    return messageOf(result);
  }

  keys() {
    return keysOf(this.state);
  }

  focusedIndex() {
    const last = this.state.groups.length - 1;
    return Math.min(Math.max(this.state.focused ?? 0, 0), last);
  }

  focusedGroup() {
    return this.state.groups[this.focusedIndex()];
  }

  activeKey() {
    return activeOf(this.focusedGroup());
  }

  activeKeys() {
    return this.state.groups.map((group) => activeOf(group)).filter((key) => key !== null);
  }

  request(key) {
    return this.requests.get(key) ?? null;
  }

  isPreview(key) {
    return this.previews.has(key);
  }

  isDirty(key) {
    return this.dirty.has(key);
  }

  takeRemoved() {
    const removed = this.removed;
    this.removed = [];
    return removed;
  }

  reconcile() {
    const present = new Set(this.keys());
    for (const key of [...this.requests.keys()]) {
      if (present.has(key)) continue;
      this.requests.delete(key);
      this.previews.delete(key);
      this.dirty.delete(key);
      this.removed.push(key);
    }
  }

  previewIn(index) {
    const group = this.state.groups[index];
    return group.tabs.find((key) => this.previews.has(key) && !this.dirty.has(key)) ?? null;
  }

  open(raw) {
    const request = normalizeRequest(raw);
    if (request === null) return null;
    const key = tabKey(request);
    if (this.keys().includes(key)) return this.focusExisting(key, request);
    return this.openNew(key, request);
  }

  focusExisting(key, request) {
    const { preview, split, ...stored } = request;
    const index = groupIndexOf(this.state, key);
    this.run("open", key, index);
    this.run("focusGroup", index);
    this.requests.set(key, stored);
    if (!preview) this.previews.delete(key);
    if (split) this.splitKey(key, split);
    return key;
  }

  openNew(key, request) {
    const { preview, split, ...stored } = request;
    const index = this.focusedIndex();
    const replaced = this.previewIn(index);
    this.requests.set(key, stored);
    this.run("open", key, index);
    this.run("focusGroup", index);
    if (preview) this.previews.add(key);
    if (preview && replaced !== null) this.run("close", replaced);
    this.reconcile();
    if (split && this.keys().includes(key)) this.splitKey(key, split);
    return key;
  }

  splitKey(key, direction) {
    const refusal = this.ops.splitRefusal(this.state, key, direction);
    if (refusal !== null) return refusal;
    this.run("split", key, direction);
    this.reconcile();
    return null;
  }

  moveTo(key, group, index = null) {
    const target = this.state.groups[group];
    if (!target) return;
    let position = index;
    if (position === null) position = target.tabs.length;
    this.run("move", key, group, position);
    this.reconcile();
  }

  dropOn(key, zone) {
    if (!zone || !this.keys().includes(key)) return null;
    this.moveTo(key, zone.group);
    if (zone.edge === null || zone.edge === undefined) return null;
    return this.splitKey(key, zone.edge);
  }

  close(key) {
    if (!this.keys().includes(key)) return;
    this.run("close", key);
    this.reconcile();
  }

  closeOthers(key) {
    const index = groupIndexOf(this.state, key);
    if (index < 0) return;
    for (const other of [...this.state.groups[index].tabs]) {
      if (other !== key) this.close(other);
    }
  }

  closeActive() {
    const key = this.activeKey();
    if (key === null) return null;
    this.close(key);
    return key;
  }

  cycle(step) {
    const index = this.focusedIndex();
    const group = this.state.groups[index];
    if (group.tabs.length < 2) return;
    const current = group.tabs.indexOf(activeOf(group));
    const next = group.tabs[(Math.max(current, 0) + step + group.tabs.length) % group.tabs.length];
    this.run("open", next, index);
  }

  activate(key) {
    const index = groupIndexOf(this.state, key);
    if (index < 0) return;
    this.run("open", key, index);
    this.run("focusGroup", index);
  }

  focusGroup(index) {
    if (index < 0 || index >= this.state.groups.length) return false;
    this.run("focusGroup", index);
    return true;
  }

  resize(index, fraction) {
    this.run("resize", index, fraction);
  }

  zoneAt(point, rects) {
    return this.ops.dropZone(point, rects) ?? null;
  }

  pin(key) {
    this.previews.delete(key);
  }

  setDirty(key, flag) {
    if (!this.requests.has(key)) return;
    if (flag) {
      this.dirty.add(key);
      this.previews.delete(key);
      return;
    }
    this.dirty.delete(key);
  }

  snapshot() {
    return {
      split: this.ops.serialize(this.state),
      requests: this.keys().map((key) => this.requests.get(key)),
      previews: this.keys().filter((key) => this.previews.has(key)),
    };
  }

  static restore(snapshot, ops = splitmodel) {
    const tabs = new Tabs(ops);
    if (!snapshot || typeof snapshot.split !== "string") return tabs;
    tabs.state = ops.parse(snapshot.split);
    for (const raw of listOf(snapshot.requests)) {
      const request = normalizeRequest(raw);
      if (request === null) continue;
      const { preview, split, ...stored } = request;
      tabs.requests.set(tabKey(stored), stored);
    }
    const previews = new Set(listOf(snapshot.previews));
    for (const key of tabs.keys()) {
      if (!tabs.requests.has(key) || previews.has(key)) tabs.run("close", key);
    }
    tabs.reconcile();
    tabs.removed = [];
    return tabs;
  }
}

const AXES = { row: { length: "width", start: "x" }, column: { length: "height", start: "y" } };

function axisOf(state) {
  return AXES[state.dir] ?? AXES.row;
}

export function groupRoom(state, size, divider) {
  return size[axisOf(state).length] - divider * (state.groups.length - 1);
}

export function groupRects(state, size, divider) {
  const axis = axisOf(state);
  const count = state.groups.length;
  const room = groupRoom(state, size, divider);
  const rects = [];
  let cursor = 0;
  for (let index = 0; index < count; index += 1) {
    const length = Math.round(room * (state.sizes[index] ?? 1 / count));
    const rect = { x: 0, y: 0, width: size.width, height: size.height };
    rect[axis.start] = cursor;
    rect[axis.length] = length;
    rects.push(rect);
    cursor += length + divider;
  }
  return rects;
}

export function dropRect(zone, rects, barHeight, edgeShare) {
  const rect = rects[zone.group];
  if (!rect) return null;
  if (zone.edge === "right") {
    const width = Math.round(rect.width * edgeShare);
    return { x: rect.x + rect.width - width, y: rect.y, width, height: rect.height };
  }
  if (zone.edge === "down") {
    const height = Math.round(rect.height * edgeShare);
    return { x: rect.x, y: rect.y + rect.height - height, width: rect.width, height };
  }
  return { x: rect.x, y: rect.y, width: rect.width, height: barHeight };
}

export function beyondThreshold(from, to, distance) {
  return Math.abs(to.x - from.x) > distance || Math.abs(to.y - from.y) > distance;
}

export function dividerFraction(state, rects, index, delta, room) {
  if (room <= 0) return state.sizes[index];
  return (rects[index][axisOf(state).length] + delta) / room;
}

export function parseSnapshot(text) {
  const value = parseObject(text);
  if (value === null) return null;
  const snapshot = { savedAt: 0, view: null, viewWidth: null, collapsed: false, tabs: null };
  if (Number.isFinite(value.savedAt)) snapshot.savedAt = value.savedAt;
  if (VIEWS.includes(value.view)) snapshot.view = value.view;
  if (Number.isFinite(value.viewWidth)) snapshot.viewWidth = value.viewWidth;
  snapshot.collapsed = value.collapsed === true;
  if (typeof value.split === "string") {
    snapshot.tabs = { split: value.split, requests: value.requests, previews: value.previews };
  }
  return snapshot;
}

export function buildSnapshot(shell, now) {
  return JSON.stringify({
    version: 1,
    savedAt: now,
    view: shell.view,
    viewWidth: shell.viewWidth,
    collapsed: shell.collapsed === true,
    ...shell.tabs.snapshot(),
  });
}

export const SAVE_WAIT_MS = 10000;

const CLOSE_CHOICES = [
  { id: "save", label: "Save" },
  { id: "discard", label: "Don't save" },
  { id: "cancel", label: "Cancel" },
];

export function closeSpec(names) {
  let title = `Save changes to ${names[0]}?`;
  if (names.length > 1) title = `Save changes to ${names.length} files?`;
  return {
    title,
    lines: names,
    warning: "Your changes are lost if you do not save.",
    choices: CLOSE_CHOICES,
  };
}

/** @public */
export const COMMON_HINTS = [
  { keys: "⌘P", label: "Go to file" },
  { keys: "⌘\\", label: "Split" },
  { keys: "⌘W", label: "Close tab" },
  { keys: "⌘⌥[ ⌘⌥]", label: "Views" },
];

const TABS_HINT = { keys: "⌘⇧[ ⌘⇧]", label: "Tabs" };

export function footerEntries({ own, tabCount }) {
  if (own.length === 0) return COMMON_HINTS;
  if (tabCount > 1) return [...own, TABS_HINT];
  return own;
}
