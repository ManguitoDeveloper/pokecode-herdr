import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { ENVELOPE_BYTES } from "./fit.mjs";
import { LIMITS } from "./protocol.mjs";

export const PROMPT_CAP = 500;
export const PROMPT_TEXT_MAX = 20000;
const PROMPT_REPLY_BYTES = LIMITS.LINE_BYTES - ENVELOPE_BYTES;

function parseEntries(raw) {
  const entries = [];
  for (const line of raw.split("\n")) {
    if (line === "") continue;
    try {
      const entry = JSON.parse(line);
      if (
        typeof entry?.cwd === "string" &&
        typeof entry.text === "string" &&
        typeof entry.at === "number"
      )
        entries.push(entry);
    } catch {
      continue;
    }
  }
  return entries;
}

function mergeNewestFirst(own, others, limit) {
  const merged = [...own, ...others].sort((a, b) => b.at - a.at);
  const kept = [];
  for (const row of merged) {
    if (kept.at(-1)?.text !== row.text) kept.push(row);
    if (kept.length >= limit) break;
  }
  return kept;
}

function withinReply(rows) {
  let room = PROMPT_REPLY_BYTES;
  const kept = [];
  for (const row of rows) {
    room -= Buffer.byteLength(JSON.stringify(row)) + 1;
    if (room < 0) break;
    kept.push(row);
  }
  return kept;
}

function encode(entries) {
  return entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
}

export function createPrompts({ file, readers = new Map(), cap = PROMPT_CAP, now = Date.now }) {
  let entries = null;
  let stale = false;
  let queue = Promise.resolve();

  const load = async () => {
    if (entries !== null) return;
    try {
      const raw = await readFile(file, "utf8");
      const parsed = parseEntries(raw);
      entries = parsed.slice(-cap);
      stale = raw.split("\n").filter((line) => line !== "").length !== entries.length;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      entries = [];
    }
  };

  const rewrite = async () => {
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, encode(entries), { mode: 0o600 });
    await rename(temp, file);
  };

  const append = async (entry) => {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await appendFile(file, encode([entry]), { mode: 0o600 });
  };

  const record = async (cwd, text) => {
    await load();
    const entry = { cwd, text, at: now() };
    const before = entries.length;
    entries = entries.filter((known) => known.cwd !== cwd || known.text !== text);
    const replaced = entries.length < before;
    entries.push(entry);
    const overflow = entries.length > cap;
    if (overflow) entries = entries.slice(-cap);
    if (replaced || overflow || stale) {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await rewrite();
      stale = false;
      return;
    }
    await append(entry);
  };

  const enqueue = (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  return {
    add({ cwd, text }) {
      if (typeof cwd !== "string" || typeof text !== "string") return Promise.resolve(false);
      if (text.trim() === "" || text.length > PROMPT_TEXT_MAX) return Promise.resolve(false);
      return enqueue(async () => {
        await record(cwd, text);
        return true;
      });
    },
    list(cwd, limit = PROMPT_CAP, sources = ["pokecode"]) {
      return enqueue(async () => {
        await load();
        const own = entries
          .filter((entry) => entry.cwd === cwd)
          .reverse()
          .map(({ text, at }) => ({ text, at }));
        const asked = [...readers.values()].filter(
          (reader) => sources.includes(reader.id) && reader.readPrompts
        );
        if (asked.length === 0) return withinReply(own.slice(0, limit));
        const others = await Promise.all(asked.map((reader) => reader.readPrompts(cwd)));
        return withinReply(mergeNewestFirst(own, others.flat(), limit));
      });
    },
  };
}
