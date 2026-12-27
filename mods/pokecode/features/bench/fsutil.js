import { dirname } from "./benchmodel.js";
import { rankAll } from "./fuzzy.js";
import { CONFLICT_LETTER, GROUP_WORD, STATUS_TOKEN, STATUS_WORD } from "./scmmodel.js";

/** @public */
export const DEFAULT_LIMITS = { perFolder: 500, total: 5000 };
const LIST_TIMEOUT_MS = 15000;
const MAX_DEPTH = 40;

const LIST_SCRIPT =
  'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt "$2" ] && break; done; test -d "$1"';

const BINARY_NAMES = new Set([".ds_store"]);
const BINARY_TYPES = new Set(
  (
    "zip gz tgz bz2 xz 7z rar tar zst lz4 " +
    "pdf doc docx xls xlsx ppt pptx key pages numbers odt ods " +
    "mp3 mp4 m4a m4v wav aif aiff flac mov avi mkv webm ogg opus " +
    "ttf otf woff woff2 eot " +
    "exe dll so dylib a o obj class jar war apk ipa aab dmg pkg bin node wasm pyc " +
    "sqlite sqlite3 db realm lockb " +
    "ico avif psd ai sketch fig icns heif jp2 raw"
  ).split(" ")
);

export const TREE = Object.freeze({ pad: 6, cursor: 11, gap: 6, indent: 12, arrow: 12 });
const HIT_SLOP = 2;
const SCROLLBAR_GUTTER = 14;
const SHOWN_GROUPS = ["staged", "unstaged"];

const LETTER_RANK = { "!": 6, D: 5, M: 4, T: 4, U: 3, A: 3, R: 2, C: 2 };
const CONFLICT_TONE = "red";
const PLAIN_NAME_TONE = "t1";
const SELECTABLE = new Set(["folder", "file"]);

const NAVIGATION = {
  down: (rows, at) => step(rows, at, 1),
  up: (rows, at) => step(rows, at, -1),
  home: (rows) => ({ focus: edge(rows, 1), command: null }),
  end: (rows) => ({ focus: edge(rows, -1), command: null }),
  left: (rows, at) => climb(rows, at),
  right: (rows, at) => descend(rows, at),
  enter: (rows, at) => activate(rows, at),
};

const EDITOR_ITEM = { id: "editor", label: "Open in VS Code" };
const VIEW_ITEMS = [
  { id: "view", label: "Open in Workbench" },
  { id: "side", label: "Open to the side" },
];

/** @public */
export function listArgv(dir, cap) {
  return ["-c", LIST_SCRIPT, "files", dir, String(cap)];
}

/** @public */
export function parseListing(stdout, cap) {
  const fields = String(stdout ?? "").split("\0");
  const entries = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const name = fields[at + 1];
    if (name === "") continue;
    entries.push({ name, dir: fields[at] === "d" });
  }
  return { entries: entries.slice(0, Math.max(0, cap)), truncated: entries.length > cap };
}

function compareNames(a, b) {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  if (left !== right) return left < right ? -1 : 1;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** @public */
export function sortEntries(entries) {
  return [...entries].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    return compareNames(a.name, b.name);
  });
}

function folderCap(limits) {
  const perFolder = limits?.perFolder ?? DEFAULT_LIMITS.perFolder;
  const budget = limits?.budget ?? DEFAULT_LIMITS.total;
  return { cap: Math.max(0, Math.min(perFolder, budget)), byTotal: budget < perFolder };
}

function failure(error) {
  return { entries: [], truncated: false, byTotal: false, cap: 0, error };
}

export async function listFolder(exec, dir, limits) {
  if (typeof dir !== "string" || !dir.startsWith("/"))
    return failure("Not an absolute folder path");
  const { cap, byTotal } = folderCap(limits);
  try {
    const result = await exec("sh", listArgv(dir, cap), { timeout: LIST_TIMEOUT_MS });
    if (result.code !== 0) return failure(result.stderr.trim() || "Cannot list this folder");
    const parsed = parseListing(result.stdout, cap);
    return {
      entries: sortEntries(parsed.entries),
      truncated: parsed.truncated,
      byTotal: parsed.truncated && byTotal,
      cap,
      error: null,
    };
  } catch (error) {
    return failure(String(error?.message ?? error));
  }
}

/** @public */
export function joinPath(dir, name) {
  return `${dir.replace(/\/+$/, "")}/${name}`;
}

export function rowAtPress(localY, offsetY, zoom, rowHeight, count) {
  if (
    !Number.isFinite(localY) ||
    !Number.isFinite(offsetY) ||
    !(zoom > 0) ||
    !(rowHeight > 0) ||
    !(count > 0)
  )
    return null;
  const y = localY / zoom + offsetY;
  if (y < 0) return null;
  const index = Math.floor(y / rowHeight);
  if (index >= count) return null;
  return index;
}

export function relativePath(root, path) {
  const base = root.replace(/\/+$/, "");
  if (path === base) return "";
  if (path.startsWith(`${base}/`)) return path.slice(base.length + 1);
  return null;
}

export function depthOf(root, path) {
  const rel = relativePath(root, path);
  if (rel === null || rel === "") return 0;
  return rel.split("/").length;
}

export function isBinaryName(name) {
  const lower = String(name ?? "").toLowerCase();
  if (BINARY_NAMES.has(lower)) return true;
  const dot = lower.lastIndexOf(".");
  if (dot <= 0) return false;
  return BINARY_TYPES.has(lower.slice(dot + 1));
}

export function openRequest(
  path,
  kind,
  { repoId = null, preview = false, split = null, line = null } = {}
) {
  const request = { kind, path, repoId, preview, split };
  if (Number.isInteger(line) && line > 0) request.line = line;
  return request;
}

function letterOf(file) {
  if (file.group === "conflict") return "!";
  if (file.group === "untracked") return "U";
  if (file.status === "D") return "D";
  if (file.status === "A") return "A";
  if (file.status === "R") return "R";
  if (file.status === "C") return "C";
  if (file.status === "T") return "T";
  return "M";
}

function stronger(current, next) {
  if (current === undefined) return next;
  if (LETTER_RANK[next] > LETTER_RANK[current]) return next;
  return current;
}

export function toneOf(letter) {
  if (letter === CONFLICT_LETTER) return CONFLICT_TONE;
  return STATUS_TOKEN[letter] ?? null;
}

export function markStyle(letter, folder) {
  const tone = toneOf(letter);
  if (tone === null) return { letter: null, tone: null, nameTone: PLAIN_NAME_TONE, dot: false };
  return { letter: folder ? null : letter, tone, nameTone: tone, dot: folder };
}

function markFile(marks, root, file) {
  const letter = letterOf(file);
  const wholeDir = file.path.endsWith("/");
  const abs = joinPath(root, wholeDir ? file.path.slice(0, -1) : file.path);
  let dir = dirname(abs);
  if (wholeDir) {
    marks.dirs.set(abs, stronger(marks.dirs.get(abs), letter));
    dir = abs;
  }
  if (!wholeDir) {
    marks.files.set(abs, stronger(marks.files.get(abs), letter));
    const groups = marks.groups.get(abs) ?? [];
    if (!groups.includes(file.group)) marks.groups.set(abs, [...groups, file.group]);
  }
  while (dir.length >= root.length && dir.startsWith(root)) {
    marks.folders.set(dir, stronger(marks.folders.get(dir), letter));
    dir = dirname(dir);
  }
}

export function decorate(repos) {
  const marks = {
    files: new Map(),
    dirs: new Map(),
    folders: new Map(),
    roots: new Map(),
    groups: new Map(),
    ignored: new Set(),
  };
  for (const repo of repos ?? []) {
    if (typeof repo?.root !== "string" || repo.root === "" || repo.root === "/") continue;
    marks.roots.set(repo.root, { readOnly: repo.readOnly === true, branch: repo.branch ?? null });
    for (const file of repo.files ?? []) markFile(marks, repo.root, file);
    for (const path of repo.ignored ?? [])
      marks.ignored.add(joinPath(repo.root, path.replace(/\/+$/, "")));
  }
  return marks;
}

export function isIgnored(marks, path) {
  if (marks.ignored.size === 0) return false;
  let at = path;
  while (at !== "/" && at !== "") {
    if (marks.ignored.has(at)) return true;
    if (marks.roots.has(at)) return false;
    at = dirname(at);
  }
  return false;
}

function inherited(marks, path) {
  let dir = dirname(path);
  while (dir !== "/") {
    const letter = marks.dirs.get(dir);
    if (letter !== undefined) return letter;
    dir = dirname(dir);
  }
  return null;
}

export function markFor(marks, path, folder) {
  const own = folder ? marks.folders.get(path) : marks.files.get(path);
  if (own !== undefined) return own;
  if (marks.dirs.size === 0) return null;
  return inherited(marks, path);
}

export function arrowLeft(depth) {
  return TREE.pad + TREE.cursor + TREE.gap + depth * TREE.indent;
}

export function chevronHit(depth, x, zoom = 1) {
  if (typeof x !== "number" || !(zoom > 0)) return false;
  const left = arrowLeft(depth);
  const local = x / zoom;
  return local >= left - HIT_SLOP && local < left + TREE.arrow + HIT_SLOP;
}

export function scrollbarHit(x, width, zoom = 1) {
  if (!Number.isFinite(x) || !Number.isFinite(width) || !(zoom > 0)) return false;
  return x / zoom > width / zoom - SCROLLBAR_GUTTER;
}

function statusPhrase(letter, groups) {
  if (letter === CONFLICT_LETTER) return capitalised(GROUP_WORD.conflict);
  const word = STATUS_WORD[letter] ?? letter;
  const shown = SHOWN_GROUPS.filter((group) => groups.includes(group));
  if (shown.length === SHOWN_GROUPS.length) return `${word}, ${shown.join(" + ")}`;
  if (shown.length === 1) return `${word}, ${GROUP_WORD[shown[0]]}`;
  return word;
}

function capitalised(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function rowTooltip(row, mark, relative) {
  if (mark.ignored) return `${relative} · Ignored`;
  if (mark.letter === null) return relative;
  if (row.kind === "folder") return `${relative} · contains changes`;
  return `${relative} · ${statusPhrase(mark.letter, mark.groups)}`;
}

function limitText(listing) {
  if (listing.byTotal) return "Entry limit reached for this tree";
  return `Showing the first ${listing.cap.toLocaleString("en-US")} entries`;
}

function noteRow(kind, dir, depth, text) {
  return { key: `${kind}:${dir}`, kind, depth, text, path: dir };
}

function listingRows(dir, depth, dimmedParent, model, rows) {
  const listing = model.entries.get(dir);
  if (listing === undefined) {
    rows.push(noteRow("loading", dir, depth, "Loading…"));
    return;
  }
  if (listing.error) {
    rows.push(noteRow("error", dir, depth, listing.error));
    return;
  }
  for (const entry of listing.entries) {
    const path = joinPath(dir, entry.name);
    const open = entry.dir && model.expanded.has(path);
    const dimmed = dimmedParent || (entry.dir && model.dimmed.has(entry.name));
    const kind = entry.dir ? "folder" : "file";
    rows.push({ key: `${kind}:${path}`, kind, depth, name: entry.name, path, open, dimmed });
    if (open && depth < MAX_DEPTH) listingRows(path, depth + 1, dimmed, model, rows);
  }
  if (listing.entries.length === 0) rows.push(noteRow("empty", dir, depth, "Empty folder"));
  if (listing.truncated) rows.push(noteRow("limit", dir, depth, limitText(listing)));
}

export function buildRows(model) {
  const rows = [];
  listingRows(model.root, 0, false, model, rows);
  return rows;
}

function selectable(row) {
  return SELECTABLE.has(row.kind);
}

export function markSources(repos) {
  return repos.flatMap((repo) => [
    repo,
    repo.files,
    repo.files?.length,
    repo.ignored,
    repo.ignored?.length,
    repo.branch,
    repo.readOnly,
  ]);
}

export function sameSources(a, b) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export function filterRows(rows, query) {
  const picks = rows.filter(selectable);
  if (query === "") return { rows, matches: picks };
  const hits = new Set(
    rankAll(
      query,
      picks.map((row) => row.name),
      picks.length
    ).rows.map((hit) => picks[hit.index])
  );
  const kept = new Set();
  const matches = [];
  const trail = [];
  for (const row of picks) {
    trail.length = row.depth;
    if (hits.has(row)) {
      matches.push(row);
      kept.add(row);
      for (const parent of trail) kept.add(parent);
    }
    trail[row.depth] = row;
  }
  return { rows: picks.filter((row) => kept.has(row)), matches };
}

function edge(rows, direction) {
  const list = direction > 0 ? rows : [...rows].reverse();
  return list.find(selectable)?.key ?? null;
}

function step(rows, at, direction) {
  if (at < 0) return { focus: edge(rows, 1), command: null };
  for (let index = at + direction; index >= 0 && index < rows.length; index += direction) {
    if (selectable(rows[index])) return { focus: rows[index].key, command: null };
  }
  return { focus: rows[at].key, command: null };
}

function climb(rows, at) {
  const row = rows[at];
  if (row === undefined) return { focus: edge(rows, 1), command: null };
  if (row.kind === "folder" && row.open)
    return { focus: row.key, command: { name: "collapse", path: row.path } };
  for (let index = at - 1; index >= 0; index -= 1) {
    if (rows[index].kind === "folder" && rows[index].depth === row.depth - 1)
      return { focus: rows[index].key, command: null };
  }
  return { focus: row.key, command: null };
}

function descend(rows, at) {
  const row = rows[at];
  if (row === undefined) return { focus: edge(rows, 1), command: null };
  if (row.kind !== "folder") return { focus: row.key, command: null };
  if (!row.open) return { focus: row.key, command: { name: "expand", path: row.path } };
  const next = rows[at + 1];
  if (next !== undefined && next.depth === row.depth + 1 && selectable(next))
    return { focus: next.key, command: null };
  return { focus: row.key, command: null };
}

function activate(rows, at) {
  const row = rows[at];
  if (row === undefined) return { focus: edge(rows, 1), command: null };
  if (row.kind === "folder") return { focus: row.key, command: { name: "toggle", path: row.path } };
  return { focus: row.key, command: { name: "open", path: row.path } };
}

export function navigate(rows, focusKey, keystroke) {
  const handler = NAVIGATION[keystroke];
  if (handler === undefined || rows.length === 0) return null;
  return handler(
    rows,
    rows.findIndex((row) => row.key === focusKey)
  );
}

export function extraItems(row) {
  if (row.kind === "folder")
    return [{ id: "toggle", label: row.open ? "Collapse" : "Expand" }, EDITOR_ITEM];
  if (isBinaryName(row.name)) return [EDITOR_ITEM];
  return [...VIEW_ITEMS, EDITOR_ITEM];
}

export function settingsOf(config) {
  const explorer = config?.explorer;
  const root =
    typeof config?.workspaceRoot === "string" && config.workspaceRoot.startsWith("/")
      ? config.workspaceRoot
      : null;
  return {
    root,
    limits: {
      perFolder: explorer?.maxPerFolder ?? DEFAULT_LIMITS.perFolder,
      total: explorer?.maxTotal ?? DEFAULT_LIMITS.total,
    },
    dimmed: new Set(explorer?.dimmedFolders ?? []),
    pokecodeDir: config?.pokecodeDir ?? null,
  };
}

export async function runOk(exec, argv) {
  try {
    const result = await exec(argv[0], argv.slice(1), { timeout: LIST_TIMEOUT_MS });
    return result.code === 0;
  } catch {
    return false;
  }
}

export function serializeExpanded(root, expanded) {
  const rels = [];
  for (const path of expanded) {
    const rel = relativePath(root, path);
    if (rel !== null && rel !== "") rels.push(rel);
  }
  return JSON.stringify(rels.sort());
}

export function parseExpanded(root, text, dimmed) {
  const paths = new Set();
  let list = null;
  try {
    list = JSON.parse(text);
  } catch {
    return paths;
  }
  if (!Array.isArray(list)) return paths;
  for (const rel of list) {
    if (typeof rel !== "string" || rel === "" || rel.startsWith("/")) continue;
    const names = rel.split("/");
    if (names.includes("..") || names.includes(".") || names.includes("")) continue;
    if (names.some((name) => dimmed.has(name))) continue;
    paths.add(joinPath(root, rel));
  }
  return paths;
}
