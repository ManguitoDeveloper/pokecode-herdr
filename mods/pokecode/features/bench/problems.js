import { safely } from "../../shared/lib/io/safely.js";
import { dirname } from "./benchmodel.js";
import { displayPath, extensionOf, isInside, normalisePath, plural } from "./viewerkit.js";

const LINTABLE_TYPES = ["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts"];
const TS_TYPES = ["ts", "tsx", "mts", "cts"];
/** @public */
export const FILTERS = ["all", "error", "warning"];
export const ROW_HEIGHT = 26;

const DEFAULT_LIMITS = {
  eslintTimeoutMs: 60000,
  tscTimeoutMs: 120000,
  debounceMs: 1000,
  batchSize: 40,
  maxFiles: 200,
  maxProjects: 3,
  maxRowsPerFile: 100,
  maxFollowed: 6,
};

const NICE = "/usr/bin/nice";
const TEST = "/bin/test";
const NICE_LEVEL = "10";
const TSCONFIG = "tsconfig.json";
const TIMEOUT_SHARE = 0.9;
const ESLINT_CONCURRENCY = 2;
const IGNORED_NOTICE = /^File ignored\b/;
const NO_CONFIG = /couldn'?t find .*config|no eslint configuration/i;
const BANNER = /^(Oops!|ESLint:|$)/;
const TSC_LOCATED = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$/;
const TSC_GLOBAL = /^(error|warning) (TS\d+): (.*)$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const ESLINT_LEVELS = { 2: "error", 1: "warning" };
const SEVERITY_RANK = { error: 0, warning: 1 };
const SOLO = Symbol("solo");

function emptyCounts() {
  return { error: 0, warning: 0 };
}

/** @public */
export function countRows(rows) {
  const counts = emptyCounts();
  for (const row of rows) counts[row.severity] += 1;
  return counts;
}

/** @public */
export function compareRows(a, b) {
  if (a.line !== b.line) return a.line - b.line;
  if (a.col !== b.col) return a.col - b.col;
  if (a.severity !== b.severity) return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  return a.message.localeCompare(b.message);
}

function place(value) {
  if (Number.isInteger(value) && value > 0) return value;
  return 1;
}

function parseList(input) {
  if (Array.isArray(input)) return input;
  if (typeof input !== "string") return null;
  try {
    const parsed = JSON.parse(input);
    if (Array.isArray(parsed)) return parsed;
    return null;
  } catch {
    return null;
  }
}

function eslintSeverity(message) {
  if (message.fatal === true) return "error";
  return ESLINT_LEVELS[message.severity] ?? "warning";
}

function eslintRow(file, message) {
  if (message === null || typeof message !== "object" || typeof message.message !== "string")
    return null;
  if (IGNORED_NOTICE.test(message.message)) return null;
  return {
    file,
    line: place(message.line),
    col: place(message.column),
    severity: eslintSeverity(message),
    message: message.message,
    rule: message.ruleId ?? null,
    source: "eslint",
  };
}

/** @public */
export function parseEslint(input) {
  const rows = [];
  for (const result of parseList(input) ?? []) {
    if (typeof result?.filePath !== "string" || !Array.isArray(result.messages)) continue;
    for (const message of result.messages) {
      const row = eslintRow(result.filePath, message);
      if (row !== null) rows.push(row);
    }
  }
  return rows;
}

function resolveFile(file, cwd) {
  if (file.startsWith("/")) return normalisePath(file);
  if (typeof cwd !== "string" || cwd === "") return file;
  return normalisePath(`${cwd}/${file}`);
}

function tscSeverity(word) {
  if (word === "warning") return "warning";
  return "error";
}

/** @public */
export function parseTsc(text, { cwd = null, project = null } = {}) {
  const rows = [];
  let last = null;
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.replace(/\r$/, "");
    const located = TSC_LOCATED.exec(line);
    const global = TSC_GLOBAL.exec(line);
    if (located !== null) {
      last = {
        file: resolveFile(located[1], cwd),
        line: place(Number(located[2])),
        col: place(Number(located[3])),
        severity: tscSeverity(located[4]),
        message: located[6],
        rule: located[5],
        source: "tsc",
      };
      rows.push(last);
      continue;
    }
    if (global !== null && project !== null) {
      last = {
        file: project,
        line: 1,
        col: 1,
        severity: tscSeverity(global[1]),
        message: global[3],
        rule: global[2],
        source: "tsc",
      };
      rows.push(last);
      continue;
    }
    if (last !== null && /^\s+\S/.test(line)) last.message = `${last.message}\n${line.trim()}`;
    if (!/^\s/.test(line)) last = null;
  }
  return rows;
}

export function oneLine(message) {
  return String(message).replace(/\s*\n\s*/g, " ");
}

export function isLintable(path) {
  return LINTABLE_TYPES.includes(extensionOf(path));
}

/** @public */
export function isTypeScript(path) {
  return TS_TYPES.includes(extensionOf(path));
}

/** @public */
export function isCleanPath(path) {
  return typeof path === "string" && path.startsWith("/") && !CONTROL.test(path);
}

/** @public */
export function changedLintable(repo, max = DEFAULT_LIMITS.maxFiles) {
  const found = new Set();
  for (const file of repo.files ?? []) {
    if (file.status === "D" || file.group === "conflict") continue;
    const path = `${repo.root}/${file.path}`;
    if (isLintable(path) && isCleanPath(path)) found.add(path);
    if (found.size >= max) break;
  }
  return [...found];
}

/** @public */
export function projectDirs(file, root) {
  if (!isInside(file, root) || file === root) return [];
  const base = root.replace(/\/+$/, "");
  const dirs = [];
  let dir = file.slice(0, file.lastIndexOf("/"));
  while (isInside(dir, base)) {
    dirs.push(dir);
    if (dir === base) break;
    dir = dir.slice(0, dir.lastIndexOf("/"));
  }
  return dirs;
}

function toolPath(root, tool) {
  return `${root}/node_modules/.bin/${tool}`;
}

/** @public */
export function eslintArgv(root, files) {
  return [NICE, "-n", NICE_LEVEL, toolPath(root, "eslint"), "--format", "json", "--", ...files];
}

/** @public */
export function tscArgv(root, project) {
  return [
    NICE,
    "-n",
    NICE_LEVEL,
    toolPath(root, "tsc"),
    "--noEmit",
    "--pretty",
    "false",
    "--incremental",
    "false",
    "-p",
    project,
  ];
}

function firstUseful(text) {
  for (const line of String(text ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!BANNER.test(trimmed)) return trimmed;
  }
  return "";
}

function slow(elapsed, timeoutMs) {
  return elapsed >= timeoutMs * TIMEOUT_SHARE;
}

function failure(kind, detail) {
  return { ok: false, kind, detail };
}

function timeout(timeoutMs) {
  return failure("timeout", String(Math.round(timeoutMs / 1000)));
}

function rejected(error, elapsed, timeoutMs) {
  if (slow(elapsed, timeoutMs)) return timeout(timeoutMs);
  return failure("failed", firstUseful(error?.message) || "could not start");
}

/** @public */
export function interpretEslint(
  result,
  { elapsed = 0, timeoutMs = DEFAULT_LIMITS.eslintTimeoutMs } = {}
) {
  const list = parseList(result.stdout);
  if ((result.code === 0 || result.code === 1) && list !== null)
    return { ok: true, rows: parseEslint(list) };
  if (slow(elapsed, timeoutMs)) return timeout(timeoutMs);
  const detail = firstUseful(result.stderr) || firstUseful(result.stdout) || `exit ${result.code}`;
  if (NO_CONFIG.test(detail)) return failure("noconfig", detail);
  return failure("failed", detail);
}

/** @public */
export function interpretTsc(
  result,
  { cwd, project, elapsed = 0, timeoutMs = DEFAULT_LIMITS.tscTimeoutMs }
) {
  const rows = parseTsc(result.stdout, { cwd, project });
  if (rows.length > 0 || result.code === 0) return { ok: true, rows };
  if (slow(elapsed, timeoutMs)) return timeout(timeoutMs);
  return failure(
    "failed",
    firstUseful(result.stderr) || firstUseful(result.stdout) || `exit ${result.code}`
  );
}

async function timed(exec, argv, options, now) {
  const started = now();
  try {
    const result = await exec(argv[0], argv.slice(1), options);
    return { result, elapsed: now() - started };
  } catch (error) {
    return { error, elapsed: now() - started };
  }
}

/** @public */
export async function runEslint({
  exec,
  root,
  files,
  timeoutMs = DEFAULT_LIMITS.eslintTimeoutMs,
  now = Date.now,
}) {
  const run = await timed(exec, eslintArgv(root, files), { cwd: root, timeout: timeoutMs }, now);
  if (run.error !== undefined) return rejected(run.error, run.elapsed, timeoutMs);
  return interpretEslint(run.result, { elapsed: run.elapsed, timeoutMs });
}

/** @public */
export async function runTsc({
  exec,
  root,
  project,
  timeoutMs = DEFAULT_LIMITS.tscTimeoutMs,
  now = Date.now,
}) {
  const run = await timed(exec, tscArgv(root, project), { cwd: root, timeout: timeoutMs }, now);
  if (run.error !== undefined) return rejected(run.error, run.elapsed, timeoutMs);
  return interpretTsc(run.result, { cwd: root, project, elapsed: run.elapsed, timeoutMs });
}

async function hasTool(exec, root, tool) {
  try {
    const result = await exec(TEST, ["-x", toolPath(root, tool)]);
    return result.code === 0;
  } catch {
    return false;
  }
}

export function limitsFrom(config) {
  const given = config?.problems ?? {};
  const limits = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    if (Number.isFinite(given[key]) && given[key] > 0) limits[key] = given[key];
  }
  return limits;
}

export function savedPaths(saved) {
  if (Array.isArray(saved)) return saved.filter((path) => typeof path === "string");
  for (const candidate of [saved, saved?.path, saved?.request?.path]) {
    if (typeof candidate === "string") return [candidate];
  }
  return [];
}

function chunks(items, size) {
  const out = [];
  for (let at = 0; at < items.length; at += size) out.push(items.slice(at, at + size));
  return out;
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

const ESLINT_NOTES = {
  missing: (state) => ({ tone: "dim", text: `eslint not installed in ${state.name}` }),
  noconfig: (state) => ({ tone: "dim", text: `No eslint config in ${state.name}` }),
  failed: (state) => ({ tone: "error", text: `eslint failed: ${state.eslint.detail}` }),
  timeout: (state) => ({
    tone: "error",
    text: `eslint did not finish in ${state.eslint.detail} s`,
  }),
  running: (state) => ({
    tone: "busy",
    text: `Linting ${plural(state.queue.size + state.running, "file")}…`,
  }),
  readonly: (state) => ({ tone: "dim", text: `${state.name} is read-only: press r to lint it` }),
};

const TSC_NOTES = {
  missing: (state) => ({ tone: "dim", text: `tsc not installed in ${state.name}` }),
  noproject: (state) => ({ tone: "dim", text: `No ${TSCONFIG} found in ${state.name}` }),
  failed: (state) => ({ tone: "error", text: `tsc failed: ${state.tsc.detail}` }),
  timeout: (state) => ({ tone: "error", text: `tsc did not finish in ${state.tsc.detail} s` }),
  running: (state) => ({ tone: "busy", text: `Running tsc on ${state.tsc.projects.join(", ")}…` }),
  ok: (state) => ({
    tone: "dim",
    text: `tsc checked ${state.tsc.projects.join(", ")} in ${seconds(state.tsc.ms)}`,
  }),
};

function statusNotes(state) {
  const notes = [];
  const eslint = ESLINT_NOTES[state.eslint.state];
  if (eslint !== undefined) notes.push(eslint(state));
  const tsc = TSC_NOTES[state.tsc.state];
  if (tsc !== undefined) notes.push(tsc(state));
  if (state.tsc.state === "ok" && state.tsc.stale === true) {
    notes.push({
      tone: "dim",
      text: "tsc results are older than your last save. Press t to run it again.",
    });
  }
  return notes;
}

/** @public */
export function newState(repo) {
  return {
    id: repo.id,
    name: repo.name,
    root: repo.root,
    realRoot: repo.realRoot ?? null,
    readOnly: repo.readOnly === true,
    branch: repo.branch ?? null,
    changed: new Set(),
    pinned: new Set(),
    known: new Set(),
    queue: new Set(),
    running: 0,
    stamp: 0,
    flushing: false,
    again: false,
    watching: false,
    watch: null,
    generation: 0,
    tscQueued: false,
    tools: {},
    projects: new Map(),
    byFile: new Map(),
    tscRows: [],
    eslint: { state: "idle", detail: null },
    tsc: { state: "idle", detail: null, projects: [], ms: 0, stale: false },
  };
}

function stateRows(state) {
  const rows = [];
  for (const list of state.byFile.values()) rows.push(...list);
  rows.push(...state.tscRows);
  return rows;
}

function groupByFile(rows) {
  const files = new Map();
  for (const row of rows) {
    if (!files.has(row.file)) files.set(row.file, []);
    files.get(row.file).push(row);
  }
  return files;
}

/** @public */
export function repoEntry(state, filter = "all") {
  const rows = stateRows(state);
  const files = [];
  for (const [file, list] of [...groupByFile(rows)].sort((a, b) => a[0].localeCompare(b[0]))) {
    const shown = list
      .filter((row) => filter === "all" || row.severity === filter)
      .sort(compareRows);
    if (shown.length === 0) continue;
    files.push({ file, rel: displayPath(file, state.root), counts: countRows(list), rows: shown });
  }
  return {
    id: state.id,
    name: state.name,
    root: state.root,
    readOnly: state.readOnly,
    branch: state.branch,
    counts: countRows(rows),
    files,
    notes: statusNotes(state),
    linted: state.known.size,
  };
}

/** @public */
export function summaryOf(entries) {
  const counts = emptyCounts();
  let files = 0;
  for (const entry of entries) {
    counts.error += entry.counts.error;
    counts.warning += entry.counts.warning;
    files += entry.files.length;
  }
  return { ...counts, files };
}

export function filterCounts(entries) {
  const { error, warning } = summaryOf(entries);
  return { all: error + warning, error, warning };
}

function mergedCounts(files, path, counts) {
  const seen = files.get(path);
  if (seen === undefined) {
    files.set(path, { error: counts.error, warning: counts.warning });
    return;
  }
  seen.error += counts.error;
  seen.warning += counts.warning;
}

function markFolders(folders, path, severity) {
  let dir = dirname(path);
  while (dir !== "/") {
    if (folders.get(dir) !== "error") folders.set(dir, severity);
    dir = dirname(dir);
  }
}

export function problemMarks(entries) {
  const files = new Map();
  const folders = new Map();
  for (const entry of entries) {
    for (const file of entry.files) {
      mergedCounts(files, file.file, file.counts);
      if (file.counts.error > 0) markFolders(folders, file.file, "error");
    }
  }
  return { files, folders };
}

export function problemOf(marks, path, folder) {
  if (folder) {
    if (marks.folders.get(path) === "error") return { tone: "red", count: 0 };
    return null;
  }
  const counts = marks.files.get(path);
  if (counts === undefined) return null;
  if (counts.error > 0) return { tone: "red", count: counts.error };
  if (counts.warning > 0) return { tone: "amber", count: counts.warning };
  return null;
}

function quietNote(entry) {
  if (entry.counts.error + entry.counts.warning > 0 || entry.notes.length > 0) return null;
  if (entry.linted === 0) return { tone: "dim", text: "No changed files to lint" };
  return { tone: "dim", text: `No problems in ${plural(entry.linted, "file")}` };
}

function noteRows(entry, depth) {
  const notes = [...entry.notes];
  const quiet = quietNote(entry);
  if (quiet !== null) notes.push(quiet);
  return notes.map((note, index) => ({
    key: `note:${entry.id}:${index}`,
    kind: "note",
    depth,
    tone: note.tone,
    text: note.text,
  }));
}

function problemRows(entry, file, depth, cap) {
  const rows = file.rows.slice(0, cap).map((problem, index) => {
    const key = `problem:${entry.id}:${file.file}:${index}`;
    return { key, kind: "file", level: "problem", depth, path: key, repoId: entry.id, problem };
  });
  if (file.rows.length > cap) {
    rows.push({
      key: `more:${entry.id}:${file.file}`,
      kind: "note",
      depth,
      tone: "dim",
      text: `${file.rows.length - cap} more in this file`,
    });
  }
  return rows;
}

export function buildRows({
  entries,
  collapsed = new Set(),
  maxPerFile = DEFAULT_LIMITS.maxRowsPerFile,
}) {
  const rows = [];
  for (const entry of entries) {
    const repoKey = `repo:${entry.id}`;
    const open = !collapsed.has(repoKey);
    rows.push({
      key: repoKey,
      kind: "folder",
      level: "repo",
      depth: 0,
      path: repoKey,
      open,
      repoId: entry.id,
      name: entry.name,
      readOnly: entry.readOnly,
      branch: entry.branch,
      counts: entry.counts,
    });
    if (!open) continue;
    for (const file of entry.files) {
      const fileKey = `file:${entry.id}:${file.file}`;
      const fileOpen = !collapsed.has(fileKey);
      rows.push({
        key: fileKey,
        kind: "folder",
        level: "file",
        depth: 1,
        path: fileKey,
        open: fileOpen,
        repoId: entry.id,
        file: file.file,
        name: file.rel,
        counts: file.counts,
      });
      if (fileOpen) rows.push(...problemRows(entry, file, 2, maxPerFile));
    }
    rows.push(...noteRows(entry, 1));
  }
  return rows;
}

export function nextFilter(filter, step) {
  const at = FILTERS.indexOf(filter);
  return FILTERS[(at + step + FILTERS.length) % FILTERS.length];
}

export function openRequestFor(row, { preview }) {
  if (row?.level !== "problem") return null;
  const { problem } = row;
  return {
    kind: "code",
    path: problem.file,
    repoId: row.repoId,
    line: problem.line,
    col: problem.col,
    preview,
  };
}

class Gate {
  constructor(size) {
    this.size = size;
    this.active = 0;
    this.waiting = [];
  }

  enter() {
    if (this.active < this.size) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  leave() {
    const next = this.waiting.shift();
    if (next === undefined) {
      this.active -= 1;
      return;
    }
    next();
  }

  async run(task) {
    await this.enter();
    try {
      return await task();
    } finally {
      this.leave();
    }
  }
}

export class ProblemsService {
  constructor({ exec, watch, now = Date.now, limits = DEFAULT_LIMITS }) {
    this.exec = exec;
    this.watchFolder = watch;
    this.now = now;
    this.limits = limits;
    this.states = new Map();
    this.listeners = new Set();
    this.eslintGate = new Gate(ESLINT_CONCURRENCY);
    this.tscGate = new Gate(1);
    this.runtimes = [];
    this.followers = new Set();
    this.following = false;
    this.version = 0;
  }

  get runtime() {
    return this.runtimes[this.runtimes.length - 1] ?? null;
  }

  bind(runtime) {
    this.runtimes = this.runtimes.filter((entry) => entry !== runtime);
    this.runtimes.push(runtime);
  }

  unbind(runtime) {
    this.runtimes = this.runtimes.filter((entry) => entry !== runtime);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }

  spawn(task) {
    this.runtime?.spawn(task);
  }

  entries(filter = "all") {
    return [...this.states.values()].map((state) => repoEntry(state, filter));
  }

  stateFor(repo) {
    let state = this.states.get(repo.id);
    if (state === undefined) {
      state = newState(repo);
      this.states.set(repo.id, state);
    }
    state.name = repo.name;
    state.root = repo.root;
    state.readOnly = repo.readOnly === true;
    state.branch = repo.branch ?? null;
    state.realRoot = repo.realRoot ?? state.realRoot;
    return state;
  }

  sync(repos) {
    const seen = new Set();
    for (const repo of repos) {
      if (repo.missing === true) continue;
      seen.add(repo.id);
      const state = this.stateFor(repo);
      const changed = changedLintable(repo, this.limits.maxFiles);
      state.changed = new Set(changed);
      this.prune(state);
      const fresh = changed.filter((path) => !state.known.has(path));
      if (state.readOnly) {
        this.holdReadOnly(state);
        continue;
      }
      if (fresh.length > 0) this.schedule(state, fresh);
    }
    for (const [id, state] of [...this.states]) {
      if (seen.has(id)) continue;
      state.generation += 1;
      state.watching = false;
      state.watch?.cancel();
      this.states.delete(id);
    }
    if (this.following) this.startFollowing();
    this.emit();
  }

  prune(state) {
    const keep = (path) => state.changed.has(path) || state.pinned.has(path);
    for (const path of [...state.byFile.keys()]) {
      if (!keep(path)) state.byFile.delete(path);
    }
    for (const path of [...state.known]) {
      if (!keep(path)) state.known.delete(path);
    }
  }

  repoOfPath(path) {
    let best = null;
    let bestLength = -1;
    for (const state of this.states.values()) {
      for (const base of [state.root, state.realRoot]) {
        if (base === null || !isInside(path, base) || base.length <= bestLength) continue;
        best = state;
        bestLength = base.length;
      }
    }
    return best;
  }

  holdReadOnly(state) {
    if (state.eslint.state === "idle") state.eslint = { state: "readonly", detail: null };
  }

  lintPaths(paths, { immediate = false } = {}) {
    for (const given of paths) {
      if (!isCleanPath(given) || !isLintable(given)) continue;
      const state = this.repoOfPath(given);
      if (state === null) continue;
      if (state.readOnly && !immediate) {
        this.holdReadOnly(state);
        continue;
      }
      const path = this.owned(state, given);
      state.pinned.add(path);
      if (isTypeScript(path) && state.tsc.state === "ok") state.tsc = { ...state.tsc, stale: true };
      this.schedule(state, [path], immediate);
    }
    this.emit();
  }

  refresh() {
    for (const state of this.states.values()) {
      state.tools = {};
      state.projects = new Map();
      state.known = new Set();
      const files = new Set([...state.changed, ...state.pinned]);
      if (files.size > 0) this.schedule(state, [...files], true);
    }
    this.emit();
  }

  schedule(state, paths, immediate = false) {
    if (this.runtime === null) return;
    for (const path of paths) {
      state.queue.add(path);
      state.known.add(path);
    }
    if (state.eslint.state !== "running") state.eslint = { state: "running", detail: null };
    state.stamp += 1;
    const stamp = state.stamp;
    this.spawn(async () => {
      if (!immediate) await this.runtime?.sleep(this.limits.debounceMs);
      if (state.stamp !== stamp) return;
      await this.flush(state);
    });
  }

  async flush(state) {
    if (state.flushing) {
      state.again = true;
      return;
    }
    state.flushing = true;
    try {
      do {
        state.again = false;
        await this.lintQueued(state);
      } while (state.again);
    } finally {
      state.flushing = false;
    }
  }

  async toolReady(state, tool) {
    if (state.tools[tool] === undefined)
      state.tools[tool] = await hasTool(this.exec, state.root, tool);
    return state.tools[tool];
  }

  async lintQueued(state) {
    const files = [...state.queue].filter(
      (path) => state.changed.has(path) || state.pinned.has(path)
    );
    state.queue.clear();
    if (files.length === 0) {
      if (state.eslint.state === "running") state.eslint = { state: "idle", detail: null };
      this.emit();
      return;
    }
    if (!(await this.toolReady(state, "eslint"))) {
      state.eslint = { state: "missing", detail: null };
      this.emit();
      return;
    }
    state.running = files.length;
    this.emit();
    let outcome = { state: "ok", detail: null };
    for (const batch of chunks(files, this.limits.batchSize)) {
      const result = await this.eslintGate.run(() =>
        runEslint({
          exec: this.exec,
          root: state.root,
          files: batch,
          timeoutMs: this.limits.eslintTimeoutMs,
          now: this.now,
        })
      );
      if (!result.ok) {
        outcome = { state: result.kind, detail: result.detail };
        break;
      }
      this.applyEslint(state, batch, result.rows);
    }
    state.running = 0;
    state.eslint = outcome;
    this.emit();
  }

  owned(state, file) {
    if (state.realRoot !== null && !isInside(file, state.root) && isInside(file, state.realRoot))
      return `${state.root}${file.slice(state.realRoot.length)}`;
    return file;
  }

  applyEslint(state, batch, rows) {
    const found = groupByFile(rows.map((row) => ({ ...row, file: this.owned(state, row.file) })));
    for (const path of batch) state.byFile.set(path, found.get(path) ?? []);
  }

  async projectIn(dir) {
    const path = `${dir}/${TSCONFIG}`;
    try {
      const result = await this.exec(TEST, ["-f", path]);
      if (result.code === 0) return path;
      return null;
    } catch {
      return null;
    }
  }

  async findProject(state, file) {
    for (const dir of projectDirs(file, state.root)) {
      if (!state.projects.has(dir)) state.projects.set(dir, await this.projectIn(dir));
      const project = state.projects.get(dir);
      if (project !== null) return project;
    }
    return null;
  }

  async projectsFor(state) {
    const found = new Set();
    for (const file of [...state.changed, ...state.pinned]) {
      if (!isTypeScript(file)) continue;
      const project = await this.findProject(state, file);
      if (project !== null) found.add(project);
      if (found.size >= this.limits.maxProjects) break;
    }
    if (found.size === 0) {
      const root = await this.projectIn(state.root);
      if (root !== null) found.add(root);
    }
    return [...found];
  }

  tscCandidates() {
    const found = [];
    for (const state of this.states.values()) {
      if ([...state.changed, ...state.pinned].some((path) => isTypeScript(path)))
        found.push(state.id);
    }
    return found;
  }

  async runTsc(ids = null) {
    const targets = [...this.states.values()].filter(
      (state) => ids === null || ids.includes(state.id)
    );
    await Promise.all(targets.map((state) => this.queueTsc(state)));
  }

  async queueTsc(state) {
    if (state.tscQueued || state.tsc.state === "running") return;
    state.tscQueued = true;
    try {
      await this.tscGate.run(() => this.tscRepo(state));
    } finally {
      state.tscQueued = false;
    }
  }

  async tscRepo(state) {
    if (!(await this.toolReady(state, "tsc"))) {
      state.tsc = { ...state.tsc, state: "missing", detail: null, projects: [] };
      this.emit();
      return;
    }
    const projects = await this.projectsFor(state);
    if (projects.length === 0) {
      state.tsc = { ...state.tsc, state: "noproject", detail: null, projects: [] };
      this.emit();
      return;
    }
    const labels = projects.map((project) => displayPath(project, state.root));
    state.tsc = { state: "running", detail: null, projects: labels, ms: 0, stale: false };
    this.emit();
    const started = this.now();
    const rows = [];
    for (const project of projects) {
      const result = await runTsc({
        exec: this.exec,
        root: state.root,
        project,
        timeoutMs: this.limits.tscTimeoutMs,
        now: this.now,
      });
      if (!result.ok) {
        state.tsc = {
          state: result.kind,
          detail: result.detail,
          projects: labels,
          ms: this.now() - started,
          stale: false,
        };
        this.emit();
        return;
      }
      rows.push(...result.rows);
    }
    state.tscRows = rows;
    state.tsc = {
      state: "ok",
      detail: null,
      projects: labels,
      ms: this.now() - started,
      stale: false,
    };
    this.emit();
  }

  countFor(given) {
    const state = this.repoOfPath(given);
    if (state === null) return emptyCounts();
    const path = this.owned(state, given);
    return countRows([
      ...(state.byFile.get(path) ?? []),
      ...state.tscRows.filter((row) => row.file === path),
    ]);
  }

  follow(owner = SOLO) {
    if (typeof this.watchFolder !== "function") return;
    this.followers.add(owner);
    this.following = true;
    this.startFollowing();
  }

  startFollowing() {
    const watching = [...this.states.values()].filter((state) => state.watching).length;
    const room = Math.max(0, this.limits.maxFollowed - watching);
    const targets = [...this.states.values()]
      .filter((state) => !state.watching && state.changed.size > 0)
      .slice(0, room);
    for (const state of targets) this.spawn(() => this.followRepo(state));
  }

  unfollow(owner = SOLO) {
    this.followers.delete(owner);
    if (this.followers.size > 0) return;
    this.following = false;
    for (const state of this.states.values()) {
      state.generation += 1;
      state.watching = false;
      state.watch?.cancel();
    }
  }

  async followRepo(state) {
    if (state.watching) return;
    state.watching = true;
    const { generation } = state;
    const current = () =>
      this.following && this.states.get(state.id) === state && state.generation === generation;
    try {
      while (current()) {
        state.watch = this.watchFolder(state.root);
        const paths = await state.watch;
        if (paths.length === 0 || !current()) break;
        safely("problems", () => this.touched(state, paths));
      }
    } catch {
      this.following = false;
    } finally {
      if (state.generation === generation) state.watching = false;
    }
  }

  touched(state, paths) {
    if (paths.includes(state.root)) {
      this.lintPaths([...state.changed, ...state.pinned]);
      return;
    }
    const hits = paths.filter((path) => state.changed.has(path) || state.pinned.has(path));
    if (hits.length > 0) this.lintPaths(hits);
  }
}
