import { spaceFolder } from "../../../shared/utils/space-folder.js";
import { shortCwd } from "../../../shared/utils/paths.js";

export const DEFAULT_SPACE_KEY = "pokecode.defaultSpace";
export const BOOT_KEY = "pokecode.defaultSpace.boot";
export const LAST_USED = "Last used";
const LAST_KEY = "last";
export const PATH_KEY = "path";
export const FINDER_KEY = "finder";
export const ALIVE_FILE = ".pokecode-alive";
const PICKER_ROWS = 8;
const SETTLE_WAIT_SECONDS = 20;
export const ALIVE_EVERY_TICKS = 40;
const LAUNCH_GAP_MS = 30_000;
export const PATH_WIDTH = 300;

export const COPY = Object.freeze({
  [PATH_KEY]: "Type a folder path…",
  [FINDER_KEY]: "Choose in Finder…",
  finderPrompt: "Use folder",
  placeholder: "~/Documents/Projects/app",
  hint: "Type a folder, then press enter",
  notFolder: "That is not a folder",
});

const NOTE_MAX = 14;
const BOOT_SCRIPT = "/bin/ps -o pid=,lstart= -p $PPID";
const HOME_NAME = "~";

const lastName = (path) => path.split("/").filter(Boolean).pop() ?? "";

export function parseDefaultSpace(value) {
  if (value === null || typeof value !== "object" || typeof value.id !== "string") return null;
  const saved = {
    id: value.id,
    name: typeof value.name === "string" ? value.name : "",
    folder: typeof value.folder === "string" ? value.folder : "",
  };
  if (saved.id === "" && saved.folder === "") return null;
  return saved;
}

function realFolder(space, panes = []) {
  return spaceFolder(space, panes);
}

function trustedFolder(saved, home) {
  if (saved.folder === "") return "";
  const legacy =
    saved.folder === home &&
    saved.name !== "" &&
    saved.name !== HOME_NAME &&
    saved.name !== lastName(home);
  if (legacy) return "";
  return saved.folder;
}

function onFolder(folder, spaces, panes) {
  return spaces.filter((space) => space.folder === folder || realFolder(space, panes) === folder);
}

export function spaceOnFolder(folder, spaces, panes = []) {
  const same = onFolder(folder, spaces, panes);
  return same.find((space) => space.active) ?? same[0] ?? null;
}

export function resolveSpace(saved, spaces, panes = [], home = "") {
  if (saved === null) return null;
  const byId = saved.id === "" ? undefined : spaces.find((space) => space.id === saved.id);
  if (byId) return byId;
  const folder = trustedFolder(saved, home);
  const same = folder === "" ? [] : onFolder(folder, spaces, panes);
  if (same.length === 1) return same[0];
  if (saved.name === "") return null;
  const named = spaces.filter((space) => space.name === saved.name);
  if (named.length === 1) return named[0];
  return null;
}

export function defaultLabel(saved, spaces, panes = [], home = "") {
  const space = resolveSpace(saved, spaces, panes, home);
  if (space !== null) return space.name;
  if (saved === null || trustedFolder(saved, home) === "") return LAST_USED;
  return saved.name || lastName(saved.folder);
}

export function pickValue(key, spaces, panes = []) {
  const space = spaces.find((entry) => entry.id === key);
  if (!space) return null;
  return { id: space.id, name: space.name, folder: realFolder(space, panes) };
}

export function folderValue(folder, space = null) {
  return { id: space?.id ?? "", name: space?.name ?? lastName(folder), folder };
}

export function refreshedValue(saved, spaces, panes, home) {
  const space = resolveSpace(saved, spaces, panes, home);
  if (space === null) return null;
  const trusted = trustedFolder(saved, home) !== "";
  const next = {
    id: space.id,
    name: space.name,
    folder: trusted ? saved.folder : realFolder(space, panes),
  };
  if (next.id === saved.id && next.name === saved.name && next.folder === saved.folder) return null;
  return next;
}

function actionRow(key) {
  return { key, label: COPY[key], note: "", bare: true, icon: null, glyph: null, group: "actions" };
}

export function pickerEntries({ spaces, home, panes = [] }) {
  const last = {
    key: LAST_KEY,
    label: LAST_USED,
    note: "",
    bare: true,
    icon: null,
    glyph: null,
    group: "spaces",
  };
  const rows = spaces.map((space) => ({
    key: space.id,
    label: space.name,
    note: shortCwd(realFolder(space, panes), home, NOTE_MAX),
    bare: true,
    icon: null,
    glyph: null,
    group: "spaces",
  }));
  return [last, ...rows, actionRow(PATH_KEY), actionRow(FINDER_KEY)];
}

export function pickerIndex(saved, spaces, panes = [], home = "") {
  const space = resolveSpace(saved, spaces, panes, home);
  if (space === null) return 0;
  return spaces.indexOf(space) + 1;
}

export function pickerWindow(entries, index, start) {
  const last = Math.max(0, entries.length - PICKER_ROWS);
  let from = Math.min(start, last);
  if (index < from) from = index;
  if (index >= from + PICKER_ROWS) from = index - PICKER_ROWS + 1;
  return { offset: from, entries: entries.slice(from, from + PICKER_ROWS), total: entries.length };
}

export function pathEntries() {
  return [
    { key: "field", label: "", group: "path" },
    { key: "note", label: "", group: "path" },
  ];
}

export function startFolder(space, fallback, panes = []) {
  return spaceFolder(space, panes) || fallback;
}

function spaceArgs(folder, args) {
  const out = { folder, focus: true };
  if (args.name) out.tab = args.name;
  if (args.argv) out.argv = args.argv;
  if (args.task) out.task = args.task;
  return out;
}

export function defaultTabPlan({ args, saved, spaces, panes = [], home = "" }) {
  if (saved === null || args.space || args.mod || spaces.some((space) => space.active)) return null;
  const folder = trustedFolder(saved, home);
  const target =
    resolveSpace(saved, spaces, panes, home) ??
    (folder === "" ? null : spaceOnFolder(folder, spaces, panes));
  if (target !== null)
    return {
      kind: "tab",
      args: { ...args, space: target.id, folder: startFolder(target, args.folder, panes) },
    };
  if (folder === "") return null;
  return { kind: "space", folder, args: spaceArgs(folder, args) };
}

export function expandPath(text, home) {
  const typed = text.trim();
  let absolute = null;
  if (typed === "~") absolute = home;
  if (typed.startsWith("~/")) absolute = `${home}${typed.slice(1)}`;
  if (typed.startsWith("/")) absolute = typed;
  if (absolute === null) return null;
  const parts = [];
  for (const part of absolute.split("/")) {
    if (part === "..") parts.pop();
    if (part !== "" && part !== "." && part !== "..") parts.push(part);
  }
  return `/${parts.join("/")}`;
}

export async function isFolder(exec, path) {
  try {
    const result = await exec("/bin/test", ["-d", path]);
    return result.code === 0;
  } catch {
    return false;
  }
}

export async function bootMarker(exec) {
  try {
    const result = await exec("/bin/sh", ["-c", BOOT_SCRIPT]);
    const text = result.stdout.trim();
    if (result.code !== 0 || text === "") return null;
    return text;
  } catch {
    return null;
  }
}

export function parseAlive(text) {
  const stamp = Number(text);
  if (!Number.isFinite(stamp) || stamp <= 0) return null;
  return stamp;
}

export function isLaunch({ boot, seenBoot, alive, now }) {
  if (boot !== null && boot !== seenBoot) return true;
  return alive !== null && now - alive > LAUNCH_GAP_MS;
}

export function startupPlan({ launch, saved, spaces, panes = [], home = "" }) {
  if (!launch || saved === null) return null;
  const target = resolveSpace(saved, spaces, panes, home);
  if (target !== null) {
    if (target.active) return null;
    return { kind: "select", id: target.id };
  }
  const folder = trustedFolder(saved, home);
  if (folder === "") return null;
  return { kind: "open", folder };
}

export function startupReady(spaces, machines, waited, unread = false) {
  if (waited >= SETTLE_WAIT_SECONDS) return true;
  if (unread || spaces.length === 0) return false;
  return machines.every((machine) => machine.layout !== "loading");
}
