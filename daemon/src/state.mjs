import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { CHAT_SUMMARY_FIELDS, TOKEN_FIELDS } from "./protocol.mjs";

export const DAEMON_ID = "pokecoded/1.0.0";

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

export const FILES = Object.freeze({
  daemon: "daemon.json",
  chats: "chats.json",
  config: "config.json",
  limits: "limits.json",
});

export const CONFIG_DEFAULTS = Object.freeze({
  pool: 8,
  idleCloseMin: 10,
  idleExitMin: 30,
  frameMs: 50,
  turns: 40,
  phonePing: true,
  settingSources: Object.freeze(["user", "project", "local"]),
  usageDays: 30,
  usageScanEveryS: 60,
  maxTails: 4,
});

const DAEMON_FIELDS = [
  "pid",
  "port",
  "wsPort",
  "wireDir",
  "inboxDir",
  "token",
  "version",
  "sdk",
  "claude",
  "proves",
  "started",
];

const MOD_INBOX = join(homedir(), ".config", "herdr-app", "mods", "pokecode", ".pokecode-inbox");

/** @type {(...args: any[]) => any} */
const noop = () => {};

let tempSequence = 0;

export function stateDir(env = process.env) {
  const override = env.POKECODE_STATE;
  if (typeof override === "string" && override !== "") return resolve(override);
  return join(homedir(), ".local", "state", "pokecode", "pokecode");
}

export function inboxDir(env = process.env) {
  const override = env.POKECODE_INBOX;
  if (typeof override === "string" && override !== "") return resolve(override);
  if (typeof env.POKECODE_STATE === "string" && env.POKECODE_STATE !== "")
    return join(stateDir(env), "inbox");
  return MOD_INBOX;
}

export function newToken() {
  return randomBytes(24).toString("hex");
}

export function emptyTokens() {
  return Object.fromEntries(TOKEN_FIELDS.map((field) => [field, 0]));
}

const KIND_CHECKS = {
  number: (value) => Number.isFinite(value) && value > 0,
  boolean: (value) => typeof value === "boolean",
  array: (value, fallback) =>
    Array.isArray(value) && value.every((entry) => typeof entry === typeof fallback[0]),
};

function kindOf(value) {
  if (Array.isArray(value)) return "array";
  return typeof value;
}

export function mergeConfig(stored) {
  const merged = { ...CONFIG_DEFAULTS, settingSources: [...CONFIG_DEFAULTS.settingSources] };
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return merged;
  for (const [key, value] of Object.entries(stored)) {
    if (!(key in CONFIG_DEFAULTS)) {
      merged[key] = value;
      continue;
    }
    const fallback = CONFIG_DEFAULTS[key];
    const check = KIND_CHECKS[kindOf(fallback)];
    if (check(value, fallback)) merged[key] = value;
  }
  return merged;
}

export function summarize(chat, record) {
  const finished = record.finished ?? 0;
  const seen = record.seen ?? 0;
  const base = Object.fromEntries(
    CHAT_SUMMARY_FIELDS.map((field) => [field, record[field] ?? null])
  );
  return {
    ...base,
    chat,
    state: record.state ?? "idle",
    pinned: record.pinned === true,
    unread: finished > seen,
    updated: record.updated ?? record.created ?? 0,
    tokens: { ...emptyTokens(), ...record.tokens },
  };
}

export function summaries(store) {
  return Object.entries(store.chats)
    .map(([chat, record]) => summarize(chat, record))
    .sort((a, b) => b.updated - a.updated);
}

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function createState({ dir = stateDir() } = {}) {
  const chains = new Map();

  const pathOf = (name) => join(dir, name);

  async function ensure() {
    await mkdir(dir, { recursive: true, mode: DIR_MODE });
    await chmod(dir, DIR_MODE);
  }

  async function writeAtomic(name, text) {
    await ensure();
    tempSequence += 1;
    const temp = pathOf(`.${name}.${process.pid}.${tempSequence}.tmp`);
    try {
      await writeFile(temp, text, { mode: FILE_MODE, flag: "wx" });
      await rename(temp, pathOf(name));
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  function writeJson(name, value) {
    const text = `${JSON.stringify(value, null, 2)}\n`;
    const previous = chains.get(name) ?? Promise.resolve();
    const next = previous.catch(noop).then(() => writeAtomic(name, text));
    chains.set(name, next);
    next.then(noop, noop).then(() => {
      if (chains.get(name) === next) chains.delete(name);
    });
    return next;
  }

  async function flush() {
    await Promise.allSettled([...chains.values()]);
  }

  async function read(name) {
    let text;
    try {
      text = await readFile(pathOf(name), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return { ok: false, reason: "missing" };
      throw error;
    }
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch {
      return { ok: false, reason: "invalid" };
    }
  }

  async function readJson(name, fallback = null) {
    const found = await read(name);
    if (found.ok) return found.value;
    return fallback;
  }

  async function loadConfig() {
    const found = await read(FILES.config);
    if (found.ok) return mergeConfig(found.value);
    if (found.reason === "missing") await writeJson(FILES.config, CONFIG_DEFAULTS);
    return mergeConfig(null);
  }

  async function loadChats() {
    const stored = await readJson(FILES.chats);
    if (plainObject(stored) && stored.v === 1 && plainObject(stored.chats)) return stored;
    return { v: 1, chats: {} };
  }

  function saveChats(store) {
    return writeJson(FILES.chats, store);
  }

  async function loadLimits() {
    const stored = await readJson(FILES.limits);
    if (plainObject(stored) && plainObject(stored.five_hour) && plainObject(stored.seven_day))
      return stored;
    return null;
  }

  function saveLimits(limits) {
    return writeJson(FILES.limits, limits);
  }

  async function readDaemon() {
    const stored = await readJson(FILES.daemon);
    if (plainObject(stored) && Number.isInteger(stored.pid) && Number.isInteger(stored.port))
      return stored;
    return null;
  }

  function writeDaemon(fields) {
    const record = Object.fromEntries(DAEMON_FIELDS.map((field) => [field, fields[field] ?? null]));
    return writeJson(FILES.daemon, record);
  }

  async function removeDaemon(pid) {
    await flush();
    const current = await readDaemon();
    if (current === null || current.pid !== pid) return false;
    await rm(pathOf(FILES.daemon), { force: true });
    return true;
  }

  return {
    dir,
    pathOf,
    ensure,
    readJson,
    writeJson,
    flush,
    loadConfig,
    loadChats,
    saveChats,
    loadLimits,
    saveLimits,
    readDaemon,
    writeDaemon,
    removeDaemon,
  };
}
