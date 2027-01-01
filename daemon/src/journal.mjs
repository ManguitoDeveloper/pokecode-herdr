import { createHash } from "node:crypto";
import * as nodeFs from "node:fs";
import { dirname, join } from "node:path";
import { ERROR_CODES, OPS, STATUSES } from "./protocol.mjs";
import { HANDBACKS, REASONS } from "./reasons.mjs";

export const JOURNAL_MAX_BYTES = 1024 * 1024;
const JOURNAL_ACTIONS = Object.freeze([
  ...OPS,
  "start",
  "stop",
  "claude",
  "restart",
  "internal",
  "crash",
  "other",
]);
const JOURNAL_CODES = Object.freeze(["ok", ...ERROR_CODES, ...REASONS, ...HANDBACKS, "unknown"]);
const JOURNAL_STATES = Object.freeze([...STATUSES, "none"]);

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const SHORT = 8;
const UUID = /^(?:term-)?([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const journalFile = (stateFolder) => join(dirname(stateFolder), "logs", "engine.log");

const among = (list, value, fallback) => (list.includes(value) ? value : fallback);

export function shortChat(chat) {
  if (typeof chat !== "string" || chat === "") return "-";
  const known = UUID.exec(chat);
  if (known) return known[1];
  return createHash("sha256").update(chat).digest("hex").slice(0, SHORT);
}

const lineOf = (at, { action, code, state, chat }) =>
  `${[
    new Date(at).toISOString(),
    among(JOURNAL_ACTIONS, action, "other"),
    among(JOURNAL_CODES, code, "unknown"),
    among(JOURNAL_STATES, state, "none"),
    shortChat(chat),
  ].join(" ")}\n`;

function statOf(fs, path) {
  try {
    return fs.lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function ownFolder(fs, folder) {
  if (statOf(fs, folder) === null) fs.mkdirSync(folder, { recursive: true, mode: DIR_MODE });
  return fs.lstatSync(folder).isDirectory();
}

const plainFile = (stat) => stat.isFile() && stat.nlink === 1;

function append(fs, file, line, maxBytes) {
  const known = statOf(fs, file);
  if (known !== null && !plainFile(known)) return;
  if (known !== null && known.size + Buffer.byteLength(line) > maxBytes)
    fs.renameSync(file, `${file}.1`);
  const { O_WRONLY, O_APPEND, O_CREAT, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const flags = O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW | O_NONBLOCK;
  const handle = fs.openSync(file, flags, FILE_MODE);
  try {
    if (!plainFile(fs.fstatSync(handle))) return;
    fs.fchmodSync(handle, FILE_MODE);
    fs.writeSync(handle, line);
  } finally {
    fs.closeSync(handle);
  }
}

/** @param {{ file: string, now?: () => number, maxBytes?: number, fs?: typeof nodeFs }} options */
export function createJournal({ file, now = Date.now, maxBytes = JOURNAL_MAX_BYTES, fs = nodeFs }) {
  return {
    file,
    write(entry) {
      try {
        if (ownFolder(fs, dirname(file))) append(fs, file, lineOf(now(), entry), maxBytes);
      } catch {
        return;
      }
    },
  };
}
