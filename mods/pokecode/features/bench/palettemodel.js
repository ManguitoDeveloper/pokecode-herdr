import { DEFAULT_LIMIT, rankAll } from "./fuzzy.js";
import { viewKindFor } from "./benchmodel.js";

/** @public */
export const MAX_SHOWN = DEFAULT_LIMIT;
export const VISIBLE_ROWS = 10;
/** @public */
export const MAX_QUERY = 120;
/** @public */
export const MAX_RECENT = 30;
const MAX_FILES_PER_REPO = 40000;
/** @public */
export const LIST_CONCURRENCY = 3;
/** @public */
export const FILE_CACHE_MS = 300000;
/** @public */
export const ERROR_RETRY_MS = 15000;
export const RECENT_KEY = "pokecode-bench.recent";
export const RECENT_KINDS = ["code", "markdown", "image", "diff"];
/** @public */
export const LIST_ARGV = [
  "--no-optional-locks",
  "-c",
  "core.fsmonitor=false",
  "ls-files",
  "-z",
  "--cached",
  "--others",
  "--exclude-standard",
];

const RECENT_BOOST = 40;
const MIN_THUMB = 16;
const CONTROL = /[\x00-\x1f\x7f]/;
const CONTROL_ALL = /[\x00-\x1f\x7f]/g;
const LAST_WORD = /[^\s/._-]*[\s/._-]*$/;

/** @public */
export function parseFileList(stdout, max = MAX_FILES_PER_REPO) {
  const paths = stdout.split("\0").filter((path) => path !== "");
  return { paths: paths.slice(0, max), truncated: paths.length > max };
}

/** @public */
export function repoStamp(repo) {
  const structural = (repo.files ?? [])
    .filter((file) => file.status !== "M")
    .map((file) => `${file.group}${file.status}${file.path}`);
  return [repo.branch ?? "", repo.ahead ?? 0, repo.behind ?? 0, ...structural].join("\0");
}

/** @public */
export function withoutDeleted(repo, paths) {
  const deleted = new Set();
  for (const file of repo.files ?? []) {
    if (file.group === "unstaged" && file.status === "D") deleted.add(file.path);
  }
  if (deleted.size === 0) return paths;
  return paths.filter((path) => !deleted.has(path));
}

export class FileIndex {
  constructor({ exec, now = Date.now, ttl = FILE_CACHE_MS, max = MAX_FILES_PER_REPO }) {
    this.exec = exec;
    this.now = now;
    this.ttl = ttl;
    this.max = max;
    this.lists = new Map();
    this.pending = new Set();
    this.version = 0;
    this.memo = null;
  }

  stale(repo) {
    const record = this.lists.get(repo.id);
    if (record === undefined) return true;
    const age = this.now() - record.at;
    if (record.error !== null) return age > ERROR_RETRY_MS;
    return record.stamp !== repoStamp(repo) || age > this.ttl;
  }

  async list(repo) {
    const stamp = repoStamp(repo);
    const record = { stamp, at: this.now(), paths: [], truncated: false, error: null };
    try {
      const result = await this.exec("git", [...LIST_ARGV], { cwd: repo.root });
      if (result.code === 0) {
        const listed = parseFileList(result.stdout, this.max);
        record.paths = withoutDeleted(repo, listed.paths).sort();
        record.truncated = listed.truncated;
      }
      if (result.code !== 0)
        record.error = result.stderr.trim() || `git exited with ${result.code}`;
    } catch (error) {
      record.error = error.message;
    }
    this.lists.set(repo.id, record);
    this.version += 1;
  }

  async sync(repos, onChange) {
    const todo = repos.filter((repo) => !this.pending.has(repo.id) && this.stale(repo));
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const repo = todo[next];
        next += 1;
        this.pending.add(repo.id);
        await this.list(repo);
        this.pending.delete(repo.id);
        onChange();
      }
    };
    await Promise.all(Array.from({ length: Math.min(LIST_CONCURRENCY, todo.length) }, worker));
  }

  loading(repos) {
    return repos.some((repo) => !this.lists.has(repo.id));
  }

  errors(repos) {
    return repos
      .map((repo) => this.lists.get(repo.id)?.error ?? null)
      .filter((error) => error !== null);
  }

  view(repos) {
    const key = `${this.version}:${repos.map((repo) => repo.id).join("|")}`;
    if (this.memo?.key === key) return this.memo.value;
    const entries = [];
    for (const repo of repos) {
      const record = this.lists.get(repo.id);
      if (record === undefined) continue;
      for (const path of record.paths) {
        entries.push({
          repoId: repo.id,
          repoName: repo.name,
          root: repo.root,
          path,
          abs: `${repo.root}/${path}`,
        });
      }
    }
    const value = { key, entries, paths: entries.map((entry) => entry.path) };
    this.memo = { key, value };
    return value;
  }
}

function recentBoost(rank) {
  if (rank === undefined) return 0;
  return Math.max(0, RECENT_BOOST - rank);
}

export function searchFiles(view, query, recent = [], limit = MAX_SHOWN) {
  let boost = null;
  if (recent.length > 0) {
    const ranks = new Map(recent.map((path, index) => [path, index]));
    boost = (index) => recentBoost(ranks.get(view.entries[index].abs));
  }
  const { rows, total } = rankAll(query, view.paths, limit, boost);
  return {
    total,
    rows: rows.map((row) => ({
      entry: view.entries[row.index],
      score: row.score,
      positions: row.positions,
    })),
  };
}

export function parseRecent(text) {
  if (typeof text !== "string") return [];
  try {
    const value = JSON.parse(text);
    if (!Array.isArray(value)) return [];
    return value
      .filter((path) => typeof path === "string" && path.startsWith("/"))
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function pushRecent(list, path, max = MAX_RECENT) {
  return [path, ...list.filter((entry) => entry !== path)].slice(0, max);
}

export function openRequest(entry, side, config) {
  const request = { kind: viewKindFor(entry.abs, config), path: entry.abs, repoId: entry.repoId };
  if (side) return { ...request, split: "right" };
  return { ...request, preview: true };
}

export function initialState() {
  return { query: "", at: 0, top: 0 };
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function reveal(at, top) {
  if (at < top) return at;
  if (at >= top + VISIBLE_ROWS) return at - VISIBLE_ROWS + 1;
  return top;
}

function moveCursor(state, target, count, wrap = true) {
  if (count === 0) return { ...state, at: 0, top: 0 };
  let at = clamp(target, 0, count - 1);
  if (wrap) at = (target + count) % count;
  return { ...state, at, top: reveal(at, state.top) };
}

export function scrollRows(state, rows, count) {
  if (count === 0) return state;
  const top = clamp(state.top + rows, 0, Math.max(0, count - VISIBLE_ROWS));
  const at = clamp(state.at, top, Math.min(count - 1, top + VISIBLE_ROWS - 1));
  return { ...state, at, top };
}

function replaceQuery(state, query) {
  if (query === state.query) return state;
  return { query, at: 0, top: 0 };
}

function cleanText(text) {
  const line = String(text ?? "").split(/\r?\n/)[0];
  return line.replace(CONTROL_ALL, "");
}

export function typeInto(state, text) {
  return replaceQuery(state, `${state.query}${cleanText(text)}`.slice(0, MAX_QUERY));
}

function dropBack(query, byWord) {
  if (byWord) return query.replace(LAST_WORD, "");
  return Array.from(query).slice(0, -1).join("");
}

const handled = (state, action = null) => ({ state, action, handled: true });
const step = (offset, wrap) => (state, _event, count) =>
  handled(moveCursor(state, state.at + offset, count, wrap));
const jump = (where) => (state, _event, count) =>
  handled(moveCursor(state, where(count), count, false));
const clear = (state) => handled(replaceQuery(state, ""));
const choose = (side) => (state) => handled(state, { type: "open", side });

const PLAIN_KEYS = {
  escape: (state) => handled(state, { type: "close" }),
  enter: choose(false),
  down: step(1, true),
  up: step(-1, true),
  pagedown: step(VISIBLE_ROWS, false),
  pageup: step(-VISIBLE_ROWS, false),
  home: jump(() => 0),
  end: jump((count) => count - 1),
  backspace: (state, event) =>
    handled(replaceQuery(state, dropBack(state.query, event.modifiers.alt))),
};

const CTRL_KEYS = { n: step(1, true), p: step(-1, true), u: clear };

const CMD_KEYS = {
  enter: choose(true),
  backspace: clear,
  v: (state) => handled(state, { type: "paste" }),
};

function lookup(table, name) {
  if (Object.hasOwn(table, name)) return table[name];
  return null;
}

function printable(event) {
  const char = event.key_char;
  if (typeof char !== "string" || char === "" || CONTROL.test(char)) return null;
  return char;
}

export function applyKey(state, event, count) {
  const { modifiers } = event;
  let table = PLAIN_KEYS;
  if (modifiers.platform) table = CMD_KEYS;
  if (!modifiers.platform && modifiers.control) table = CTRL_KEYS;
  const run = lookup(table, event.key);
  if (run !== null) return run(state, event, count);
  const char = printable(event);
  if (char === null || modifiers.platform || modifiers.control)
    return { state, action: null, handled: false };
  return handled(typeInto(state, char));
}

export function visibleRows(state, rows) {
  return rows.slice(state.top, state.top + VISIBLE_ROWS);
}

export function scrollThumb(state, count, track) {
  if (count <= VISIBLE_ROWS) return null;
  const height = Math.max(MIN_THUMB, Math.round((track * VISIBLE_ROWS) / count));
  const top = Math.round(((track - height) * state.top) / (count - VISIBLE_ROWS));
  return { top, height };
}

export function counterText(state, shown, total) {
  if (shown === 0) return "0";
  if (total > shown) return `${state.at + 1}/${shown} of ${total}`;
  return `${state.at + 1}/${shown}`;
}

export function emptyMessage({ repos, loading, errors, query, total }) {
  if (total > 0) return null;
  if (repos.length === 0) return "No repositories to search yet";
  if (loading) return "Listing files…";
  if (errors.length === repos.length) return `Could not list files: ${errors[0]}`;
  if (query.trim() === "") return "No files found";
  return `No file matches "${query.trim()}"`;
}
