import { isSafePath } from "./refs.js";

export const BENCH_VIEWS = ["explorer", "scm", "gallery", "github", "containers"];
export const OPEN_KINDS = ["diff", "code", "markdown", "image"];
export const OPEN_VIEW = "scm";
export const DEFAULT_BENCH = Object.freeze({ open: false, view: "explorer" });
export const KEY_PREFIX = "bench-";

export const KEY_COMMANDS = Object.freeze([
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
]);

export const HERDR_FALLBACKS = Object.freeze({
  closetab: Object.freeze({ command: "tab.close", args: {} }),
  goto: Object.freeze({ command: "mod.open", args: { name: "picker" } }),
  "group-1": Object.freeze({ command: "tab.select", args: { index: 1 } }),
  "group-2": Object.freeze({ command: "tab.select", args: { index: 2 } }),
  "group-3": Object.freeze({ command: "tab.select", args: { index: 3 } }),
  "tab-prev": Object.freeze({ command: "tab.prev", args: {} }),
  "tab-next": Object.freeze({ command: "tab.next", args: {} }),
  "view-prev": Object.freeze({ command: "space.prev", args: {} }),
  "view-next": Object.freeze({ command: "space.next", args: {} }),
});

export function openTarget(path, kind, line) {
  if (typeof path !== "string" || path === "") return null;
  const target = { path };
  if (OPEN_KINDS.includes(kind)) target.kind = kind;
  if (Number.isInteger(line) && line > 0) target.line = line;
  return target;
}

export function revealTarget(path, folder, line) {
  if (!isSafePath(path)) return null;
  const target = { path, reveal: true, folder: folder === true };
  if (Number.isInteger(line) && line > 0) target.line = line;
  return target;
}

export function keyCommand(name) {
  if (typeof name !== "string" || !name.startsWith(KEY_PREFIX)) return null;
  const key = name.slice(KEY_PREFIX.length);
  if (KEY_COMMANDS.includes(key)) return key;
  return null;
}

export function pickBench(bench, view) {
  if (!BENCH_VIEWS.includes(view)) return bench;
  if (bench.open && bench.view === view) return { ...bench, open: false };
  return { open: true, view };
}

export function hideBench(bench) {
  return { ...bench, open: false };
}
