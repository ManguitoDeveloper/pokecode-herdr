import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { open, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { TOKEN_FIELDS } from "./protocol.mjs";

export const INDEX_VERSION = 1;
export const DEFAULT_ROOT = join(homedir(), ".claude", "projects");

const CHUNK_BYTES = 1048576;
const RECENT_IDS = 5000;
const CHECKPOINT_MS = 10000;
const PROGRESS_MS = 250;
const SETTLED_MS = 2000;
const STAT_BATCH = 32;
const NEWLINE = 10;
const USAGE_MARK = Buffer.from('"usage"');
const ASSISTANT_MARK = Buffer.from('"assistant"');
const SYNTHETIC_MODEL = "<synthetic>";
const UNKNOWN_MODEL = "unknown";

/** @type {(...args: any[]) => any} */
const noop = () => {};
const pad = (value) => String(value).padStart(2, "0");
const count = (value) => {
  if (Number.isFinite(value) && value > 0) return value;
  return 0;
};

export const emptyTokens = () => Object.fromEntries(TOKEN_FIELDS.map((field) => [field, 0]));

export function addTokens(target, delta) {
  for (const field of TOKEN_FIELDS) target[field] += delta[field];
  return target;
}

export const emptyIndex = () => ({
  v: INDEX_VERSION,
  files: {},
  dirs: {},
  days: {},
  sessions: {},
  activity: {},
  recentIds: [],
});

export function parseIndex(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return emptyIndex();
  }
  if (value?.v !== INDEX_VERSION) return emptyIndex();
  const base = emptyIndex();
  return {
    v: INDEX_VERSION,
    files: value.files ?? base.files,
    dirs: value.dirs ?? base.dirs,
    days: value.days ?? base.days,
    sessions: value.sessions ?? base.sessions,
    activity: value.activity ?? base.activity,
    recentIds: value.recentIds ?? base.recentIds,
  };
}

export function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
  renameSync(temp, file);
}

export function dayKey(ms) {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function windowStart(now, days) {
  const start = new Date(now);
  start.setDate(start.getDate() - (days - 1));
  start.setHours(0, 0, 0, 0);
  return start.getTime();
}

function cacheWritten(usage) {
  if (typeof usage.cache_creation_input_tokens === "number")
    return count(usage.cache_creation_input_tokens);
  const parts = usage.cache_creation;
  if (parts === null || typeof parts !== "object") return 0;
  return Object.values(parts).reduce((sum, part) => sum + count(part), 0);
}

function tokensOf(usage) {
  const input = count(usage.input_tokens);
  const output = count(usage.output_tokens);
  const cacheWrite = cacheWritten(usage);
  return {
    input,
    output,
    cacheRead: count(usage.cache_read_input_tokens),
    cacheWrite,
    total: input + output + cacheWrite,
  };
}

function parseEntry(text) {
  let line;
  try {
    line = JSON.parse(text);
  } catch {
    return null;
  }
  if (line?.type !== "assistant") return null;
  const message = line.message;
  const ts = Date.parse(line.timestamp);
  if (typeof message?.id !== "string" || typeof line.sessionId !== "string" || Number.isNaN(ts))
    return null;
  if (message.usage === null || typeof message.usage !== "object") return null;
  if (message.model === SYNTHETIC_MODEL) return null;
  const tokens = tokensOf(message.usage);
  if (tokens.total + tokens.cacheRead === 0) return null;
  return {
    id: message.id,
    session: line.sessionId,
    model: message.model ?? UNKNOWN_MODEL,
    ts,
    tokens,
  };
}

function openState(index, cutoffDay) {
  return {
    index,
    cutoffDay,
    activity: new Map(Object.entries(index.activity).map(([day, ids]) => [day, new Set(ids)])),
    seen: new Set(index.recentIds),
    fresh: [],
  };
}

function record(state, entry) {
  const day = dayKey(entry.ts);
  if (day < state.cutoffDay || state.seen.has(entry.id)) return;
  state.seen.add(entry.id);
  state.fresh.push({ ts: entry.ts, id: entry.id });
  const { days, sessions } = state.index;
  const bucket = (days[day] ??= { models: {}, sessions: 0 });
  addTokens((bucket.models[entry.model] ??= emptyTokens()), entry.tokens);
  const active = state.activity.get(day) ?? new Set();
  active.add(entry.session);
  state.activity.set(day, active);
  bucket.sessions = active.size;
  const session = (sessions[entry.session] ??= { day, tokens: emptyTokens() });
  if (day < session.day) session.day = day;
  addTokens(session.tokens, entry.tokens);
}

function settle(state) {
  const { index, cutoffDay } = state;
  state.fresh.sort((a, b) => a.ts - b.ts);
  index.recentIds = [...index.recentIds, ...state.fresh.map((entry) => entry.id)].slice(
    -RECENT_IDS
  );
  state.fresh = [];
  for (const day of Object.keys(index.days)) {
    if (day < cutoffDay) delete index.days[day];
  }
  for (const day of [...state.activity.keys()]) {
    if (day < cutoffDay) state.activity.delete(day);
  }
  for (const [id, session] of Object.entries(index.sessions)) {
    if (session.day < cutoffDay) delete index.sessions[id];
  }
  index.activity = Object.fromEntries([...state.activity].map(([day, ids]) => [day, [...ids]]));
}

async function inBatches(items, run) {
  const results = [];
  for (let at = 0; at < items.length; at += STAT_BATCH)
    results.push(...(await Promise.all(items.slice(at, at + STAT_BATCH).map(run))));
  return results;
}

function absent(error) {
  if (error.code === "ENOENT") return null;
  throw error;
}

async function listFolder(path, known) {
  const { mtimeMs } = await stat(path);
  if (known?.mtime === mtimeMs) return { path, ...known };
  const entries = await readdir(path, { withFileTypes: true });
  return {
    path,
    mtime: mtimeMs,
    dirs: entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
    files: entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
      .map((entry) => entry.name),
  };
}

async function listTree(root, known) {
  const folders = {};
  const paths = [];
  const settledBefore = Date.now() - SETTLED_MS;
  let level = [root];
  while (level.length > 0) {
    const listed = await inBatches(level, (path) => listFolder(path, known[path]).catch(absent));
    level = [];
    for (const folder of listed) {
      if (folder === null) continue;
      const { path, mtime, dirs, files } = folder;
      if (mtime < settledBefore) folders[path] = { mtime, dirs, files };
      level.push(...dirs.map((name) => join(path, name)));
      paths.push(...files.map((name) => join(path, name)));
    }
  }
  return { folders, paths: paths.sort() };
}

async function listTranscripts(root, since, known) {
  const { folders, paths } = await listTree(root, known);
  const stats = await inBatches(paths, (path) => stat(path).catch(() => null));
  const found = paths.flatMap((path, at) => {
    const info = stats[at];
    if (info === null || info.mtimeMs < since) return [];
    return [{ path, size: info.size, mtime: info.mtimeMs }];
  });
  return { folders, found };
}

function parses(buffer) {
  try {
    JSON.parse(buffer.toString("utf8"));
    return true;
  } catch {
    return false;
  }
}

async function scanFile(path, from, size, visit) {
  const handle = await open(path, "r");
  try {
    const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
    let position = from;
    let lineStart = from;
    let carry = [];
    while (position < size) {
      const { bytesRead } = await handle.read(
        chunk,
        0,
        Math.min(CHUNK_BYTES, size - position),
        position
      );
      if (bytesRead === 0) break;
      const view = chunk.subarray(0, bytesRead);
      let start = 0;
      let end = view.indexOf(NEWLINE);
      while (end !== -1) {
        const piece = view.subarray(start, end);
        visit(carry.length === 0 ? piece : Buffer.concat([...carry, piece]));
        carry = [];
        lineStart = position + end + 1;
        start = end + 1;
        end = view.indexOf(NEWLINE, start);
      }
      if (start < bytesRead) carry.push(Buffer.from(view.subarray(start)));
      position += bytesRead;
    }
    const tail = Buffer.concat(carry);
    if (tail.length > 0 && parses(tail)) {
      visit(tail);
      lineStart = size;
    }
    return lineStart;
  } finally {
    await handle.close();
  }
}

function visitor(state) {
  return (line) => {
    if (!line.includes(USAGE_MARK) || !line.includes(ASSISTANT_MARK)) return;
    const entry = parseEntry(line.toString("utf8"));
    if (entry !== null) record(state, entry);
  };
}

function needsScan(known, file) {
  return known === undefined || known.size !== file.size || known.mtime !== file.mtime;
}

export async function scanUsage({
  root = DEFAULT_ROOT,
  indexFile,
  days = 30,
  now = Date.now(),
  checkpointMs = CHECKPOINT_MS,
  onProgress = noop,
}) {
  const since = windowStart(now, days);
  const previous = await readFile(indexFile, "utf8").catch(() => "");
  const index = parseIndex(previous);
  const state = openState(index, dayKey(since));
  const { folders, found } = await listTranscripts(root, since, index.dirs);
  index.dirs = folders;
  const known = index.files;
  index.files = {};
  for (const file of found) {
    if (known[file.path] !== undefined) index.files[file.path] = known[file.path];
  }
  const work = found.filter((file) => needsScan(known[file.path], file));
  const visit = visitor(state);
  let lastSave = Date.now();
  onProgress({ done: 0, total: work.length });
  for (const [position, file] of work.entries()) {
    const before = known[file.path];
    const from = before !== undefined && file.size >= before.size ? before.offset : 0;
    const offset = await scanFile(file.path, from, file.size, visit).catch(() => null);
    if (offset !== null) index.files[file.path] = { size: file.size, mtime: file.mtime, offset };
    onProgress({ done: position + 1, total: work.length });
    if (Date.now() - lastSave >= checkpointMs) {
      settle(state);
      writeJsonAtomic(indexFile, index);
      lastSave = Date.now();
    }
  }
  settle(state);
  if (JSON.stringify(index) !== previous) writeJsonAtomic(indexFile, index);
  return { scanned: work.length, index };
}

async function main() {
  const { values } = parseArgs({
    options: {
      root: { type: "string" },
      index: { type: "string" },
      days: { type: "string" },
      now: { type: "string" },
    },
  });
  if (values.index === undefined) throw new Error("--index is required");
  let printed = 0;
  const onProgress = (progress) => {
    const at = Date.now();
    if (progress.done !== progress.total && at - printed < PROGRESS_MS) return;
    printed = at;
    process.stdout.write(`${JSON.stringify(progress)}\n`);
  };
  await scanUsage({
    root: values.root,
    indexFile: values.index,
    days: values.days === undefined ? undefined : Number(values.days),
    now: values.now === undefined ? undefined : Number(values.now),
    onProgress,
  });
}

if (import.meta.main) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
