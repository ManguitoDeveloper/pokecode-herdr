import { lstat, open, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { backwardChunks } from "./backward.mjs";
import { insideOf } from "./inside.mjs";
import { isTurnStart, normalizeLines, promptLabel } from "./normalize.mjs";

const CHUNK_BYTES = 1048576;
const HEAD_BYTES = 65536;
const TAIL_BYTES = 262144;
const PROJECT_KEY = /^[A-Za-z0-9-]+$/;
const DEFAULT_TURNS = 40;
const DEFAULT_SESSIONS = 50;
const TITLE_CHARS = 120;
const SKIPPED_PREFIXES = [
  '{"type":"api-request',
  '{"type":"file-history',
  '{"type":"queue-operation',
  '{"type":"progress',
].map((prefix) => Buffer.from(prefix));
const ATTACHMENT_PREFIX = Buffer.from('{"type":"attachment');
const QUEUED_MARKER = Buffer.from('"queued_command"');
const USER_MARKER = Buffer.from('"type":"user"');

export function projectsRoot() {
  return join(homedir(), ".claude", "projects");
}

export function projectDir(cwd, root = projectsRoot()) {
  return join(root, cwd.replace(/[^A-Za-z0-9]/g, "-"));
}

function startsWith(buffer, prefix) {
  return buffer.subarray(0, prefix.length).equals(prefix);
}

function skipped(buffer) {
  if (SKIPPED_PREFIXES.some((prefix) => startsWith(buffer, prefix))) return true;
  return startsWith(buffer, ATTACHMENT_PREFIX) && !buffer.includes(QUEUED_MARKER);
}

function parseLine(buffer) {
  if (buffer === null || skipped(buffer)) return null;
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * @type {{
 *   parse: (buffer: Buffer | null, terminated?: boolean) => any,
 *   anchor: (before: string | null) => (buffer: Buffer) => boolean,
 *   startsTurn: (buffer: Buffer) => boolean,
 *   isTurnStart: (line: any) => boolean,
 * }}
 */
const CLAUDE_FORMAT = {
  parse: parseLine,
  anchor: (before) => {
    const marker = Buffer.from(`"uuid":"${before}"`);
    return (buffer) => buffer.includes(marker);
  },
  startsTurn: (buffer) => buffer.includes(USER_MARKER) && isTurnStart(parseLine(buffer)),
  isTurnStart,
};

export async function readBackward(
  path,
  { turns = DEFAULT_TURNS, before = null, chunk = CHUNK_BYTES, format = CLAUDE_FORMAT } = {}
) {
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    const stats = { bytesRead: 0 };
    const anchors = format.anchor(before);
    const kept = [];
    let anchored = before === null;
    let end = size;
    let start = size;
    let counted = 0;
    let more = false;
    for await (const batch of backwardChunks(handle, size, chunk, stats)) {
      for (const entry of batch) {
        if (!anchored) {
          if (entry.line !== null && anchors(entry.line)) {
            anchored = true;
            end = entry.start;
            start = entry.start;
          }
          continue;
        }
        if (counted >= turns) {
          if (entry.line !== null && format.startsTurn(entry.line)) more = true;
          continue;
        }
        const line = format.parse(entry.line, entry.terminated);
        if (line === null && !entry.terminated) {
          end = entry.start;
          continue;
        }
        start = entry.start;
        if (line === null) continue;
        kept.push(line);
        if (format.isTurnStart(line)) counted += 1;
      }
      if (counted >= turns) break;
    }
    if (!anchored) return { lines: [], more: false, start: 0, end: 0, bytesRead: stats.bytesRead };
    return { lines: kept.reverse(), more, start, end, bytesRead: stats.bytesRead };
  } finally {
    await handle.close();
  }
}

export async function loadHistory(
  path,
  { turns = DEFAULT_TURNS, before = null, now = Date.now, chunk = CHUNK_BYTES } = {}
) {
  const page = await readBackward(path, { turns, before, chunk });
  const items = normalizeLines(page.lines, { now, close: before !== null });
  return { items, more: page.more, start: page.start, end: page.end, bytesRead: page.bytesRead };
}

async function readSlice(handle, position, length) {
  const buffer = Buffer.allocUnsafe(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead).toString("utf8");
}

function parseSlice(text, { partialStart, partialEnd }) {
  const rows = text.split("\n");
  if (partialStart) rows.shift();
  if (partialEnd) rows.pop();
  return rows.map((row) => parseLine(Buffer.from(row))).filter((line) => line !== null);
}

async function describeSession(path, size, updated) {
  const handle = await open(path, "r");
  try {
    const headLength = Math.min(size, HEAD_BYTES);
    const tailStart = Math.max(0, size - TAIL_BYTES);
    const head = parseSlice(await readSlice(handle, 0, headLength), {
      partialStart: false,
      partialEnd: size > HEAD_BYTES,
    });
    const tail = parseSlice(await readSlice(handle, tailStart, size - tailStart), {
      partialStart: tailStart > 0,
      partialEnd: false,
    });
    const last = (type, field) =>
      [...head, ...tail]
        .filter((line) => line.type === type && typeof line[field] === "string")
        .at(-1)?.[field];
    const prompt = head.find((line) => isTurnStart(line));
    const label = prompt ? promptLabel(prompt).split("\n")[0].slice(0, TITLE_CHARS) : null;
    const title = last("custom-title", "customTitle") ?? last("ai-title", "aiTitle") ?? label;
    if (title === null && size <= HEAD_BYTES) return null;
    const created = Date.parse(head.find((line) => typeof line.timestamp === "string")?.timestamp);
    return {
      session: basename(path, ".jsonl"),
      title: title ?? basename(path, ".jsonl"),
      firstPrompt: label,
      cwd: head.find((line) => typeof line.cwd === "string")?.cwd ?? null,
      created: Number.isNaN(created) ? null : created,
      updated,
      size,
    };
  } finally {
    await handle.close();
  }
}

async function filesIn(dir, root) {
  let names;
  try {
    if ((await insideOf(await realpath(dir), root)) === null) return [];
    names = await readdir(dir);
  } catch {
    return [];
  }
  const files = await Promise.all(
    names
      .filter((name) => name.endsWith(".jsonl"))
      .map(async (name) => {
        const path = join(dir, name);
        const info = await lstat(path).catch(() => null);
        return { path, info };
      })
  );
  return files.filter((file) => file.info?.isFile());
}

function dirsOf({ cwd, project, root }) {
  const dirs = [projectDir(cwd, root)];
  if (typeof project === "string" && PROJECT_KEY.test(project)) dirs.push(join(root, project));
  return [...new Set(dirs)];
}

export async function listSessions({
  cwd,
  project = null,
  root = projectsRoot(),
  limit = DEFAULT_SESSIONS,
}) {
  const found = (
    await Promise.all(dirsOf({ cwd, project, root }).map((dir) => filesIn(dir, root)))
  ).flat();
  const newest = found.sort((a, b) => b.info.mtimeMs - a.info.mtimeMs);
  const sessions = [];
  for (let index = 0; index < newest.length && sessions.length < limit; index += limit) {
    const group = await Promise.all(
      newest
        .slice(index, index + limit)
        .map((file) =>
          describeSession(file.path, file.info.size, Math.floor(file.info.mtimeMs)).catch(
            () => null
          )
        )
    );
    sessions.push(...group.filter((session) => session !== null));
  }
  return sessions.slice(0, limit);
}
