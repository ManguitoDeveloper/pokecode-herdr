import { DEFAULT_ID, harnessOfArgv } from "../../../shared/lib/harness/harness.js";
import { regularFiles } from "../../../shared/lib/io/file-stats.js";
import { hasHiddenChars } from "../../../shared/utils/file-names.js";
import { mergeFiles, ownersOf } from "./claude-sessions.js";

const RECORD_FILE = /^([A-Za-z0-9_-]{1,80})\.json$/;
const SESSION_ID = /^[A-Za-z0-9_-]{1,80}$/;
const WHITESPACE = /\s+/;
const RECORD_VERSION = 1;
const MAX_PID = 99999;
export const MAX_RECORDS = 256;
export const MAX_RECORD_TEXT = 8192;
const MAX_PATH = 1024;
const LOG_NAMES = Object.freeze(["transcript.jsonl", "transcript_full.jsonl"]);

const TRANSCRIPTS_BY_HARNESS = Object.freeze({
  antigravity: (home, session) => {
    const logs = `${home}/.gemini/antigravity-cli/brain/${session}/.system_generated/logs`;
    return LOG_NAMES.map((name) => `${logs}/${name}`);
  },
});

const validPid = (pid) => Number.isSafeInteger(pid) && pid > 0 && pid <= MAX_PID;

const safeFolder = (path) =>
  typeof path === "string" &&
  path.startsWith("/") &&
  path.length <= MAX_PATH &&
  !hasHiddenChars(path) &&
  !path.split("/").includes("..");

const isAbsent = (value) => value === null || value === undefined;

function parsed(text) {
  if (typeof text !== "string" || text.length > MAX_RECORD_TEXT) return null;
  try {
    const data = JSON.parse(text);
    return data !== null && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

function trusted(data, home) {
  if (data.v !== RECORD_VERSION || data.harness === DEFAULT_ID) return false;
  if (!Object.hasOwn(TRANSCRIPTS_BY_HARNESS, data.harness)) return false;
  if (typeof data.session !== "string" || !SESSION_ID.test(data.session)) return false;
  if (!validPid(data.pid) || !(Number.isFinite(data.at) && data.at > 0)) return false;
  if (!isAbsent(data.cwd) && !safeFolder(data.cwd)) return false;
  if (isAbsent(data.transcript)) return true;
  return TRANSCRIPTS_BY_HARNESS[data.harness](home, data.session).includes(data.transcript);
}

export function parseRecord(text, name, home) {
  const terminal = RECORD_FILE.exec(name)?.[1];
  const data = parsed(text);
  if (terminal === undefined || data === null || !trusted(data, home)) return null;
  return {
    terminal,
    harness: data.harness,
    session: data.session,
    pid: data.pid,
    cwd: data.cwd ?? null,
    transcript: data.transcript ?? null,
    at: data.at,
  };
}

const isLeftover = (data) => data?.v === RECORD_VERSION && data.harness === DEFAULT_ID;

async function recordAt({ home, readFile, unlink }, path, name) {
  try {
    const text = await readFile(path);
    if (!isLeftover(parsed(text))) return parseRecord(text, name, home);
    await unlink?.(path);
    return null;
  } catch {
    return null;
  }
}

async function recordsIn({ home, dir, readdir, readFile, exec, cache, unlink = null }) {
  const names = (await readdir(dir).catch(() => []))
    .filter((name) => RECORD_FILE.test(name))
    .sort()
    .slice(0, MAX_RECORDS);
  const paths = names.map((name) => `${dir}/${name}`);
  const stamps = await regularFiles(exec, paths, MAX_RECORD_TEXT);
  const kept = new Map();
  const read = paths.map(async (path, at) => {
    const stamp = stamps.get(path);
    if (stamp === undefined) return null;
    const held = cache.get(path);
    const record =
      held?.stamp === stamp
        ? held.record
        : await recordAt({ home, readFile, unlink }, path, names[at]);
    kept.set(path, { stamp, record });
    return record;
  });
  const records = (await Promise.all(read)).filter((record) => record !== null);
  cache.clear();
  for (const [path, entry] of kept) cache.set(path, entry);
  return records;
}

const identityOf = (record) =>
  `${record.terminal} ${record.harness} ${record.session} ${record.pid}`;

const answered =
  (exec) =>
  async (...args) => {
    const result = await exec(...args);
    if (result.code !== 0 && (result.code !== 1 || result.stderr))
      throw new Error(`process list unreadable (${result.code})`);
    return result;
  };

async function aliveTerminals(exec, records, session) {
  const byPid = new Map(records.map((record) => [record.pid, record.harness]));
  const runs = (argv, pid) => harnessOfArgv(argv.split(WHITESPACE))?.id === byPid.get(pid);
  const owners = await ownersOf(answered(exec), records, runs);
  const alive = records.filter((record) => {
    const owner = owners.get(record.pid);
    if (owner?.terminal !== record.terminal || byPid.get(record.pid) !== record.harness)
      return false;
    return session === null || owner.session === session;
  });
  return new Set(alive.map((record) => record.terminal));
}

const fileOf = (record) => ({
  harness: record.harness,
  session: record.session,
  transcript: record.transcript,
  cwd: record.cwd,
  at: record.at,
  startedAt: record.at,
});

/** @param {{ home: string, dir: string, readdir: (dir: string) => Promise<string[]>, readFile: (path: string) => Promise<string | null>, exec: (...args: any[]) => Promise<any>, ownSession: () => Promise<string | null>, proof?: { key: string, terminals: Set<string> } | null, cache?: Map<string, any>, unlink?: (path: string) => Promise<void> }} deps */
export async function scanHarnessSessions({
  ownSession,
  proof = null,
  cache = new Map(),
  ...source
}) {
  const records = await recordsIn({ ...source, cache });
  if (records.length === 0) return { files: new Map(), proof: null };
  const key = records.map(identityOf).join("\n");
  const held =
    proof?.key === key
      ? proof
      : { key, terminals: await aliveTerminals(source.exec, records, await ownSession()) };
  const live = records.filter((record) => held.terminals.has(record.terminal));
  return { files: new Map(live.map((record) => [record.terminal, fileOf(record)])), proof: held };
}

export function storedRecords({ harnessCache = new Map(), sayRecords = [] }) {
  const terminals = [...harnessCache.values()].map((entry) => entry.record);
  const leads = sayRecords.filter(
    (data) => data && typeof data.agent !== "string" && safeFolder(data.cwd)
  );
  return [...terminals, ...leads].filter(Boolean).sort((a, b) => b.at - a.at);
}

export function proofFiles(claude, harness) {
  if (!harness?.size) return claude;
  return new Map([...harness, ...claude]);
}

export function mergeLeads({ hookFiles, claudeFiles, harnessFiles = new Map() }) {
  const files = mergeFiles(hookFiles ?? new Map(), claudeFiles);
  for (const [terminal, found] of harnessFiles) {
    if (claudeFiles.has(terminal)) continue;
    const { transcript, cwd, at, harness } = found;
    if (transcript === null) files.delete(terminal);
    if (transcript !== null) files.set(terminal, { transcript, cwd, at, harness });
  }
  return files;
}

export const namedHarnesses = (files) =>
  Object.fromEntries([...files].map(([at, file]) => [at, file.harness]));
