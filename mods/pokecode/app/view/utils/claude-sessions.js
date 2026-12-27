import { transcriptSession } from "../../../shared/lib/sessions/chat-names.js";

export const RETRY_BACKOFF_MS = Object.freeze([1000, 5000, 15000]);

const SESSION_ID = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_PID = 99999;
const REGISTRY_FILE = /^(\d+)\.json$/;
const PS_LINE = /^\s*(\d+)\s+(.*)$/;
const TERMINAL_ENV = /(?:^|\s)HC_TERMINAL_ID=(\S+)/g;
const SESSION_ENV = /(?:^|\s)HC_SESSION=(\S+)/g;
const SOCKET_ENV = /(?:^|\s)HC_TERMINAL_SOCKET=\S*\/herdr-core\/([^/\s]+)\//g;
const DEFAULT_NAME = "default";
export const OWN_SESSION_SCRIPT = 'printf "%s" "${HC_SESSION-}"';
const PROJECT_CHARS = /[^A-Za-z0-9]/g;
const PS = "/bin/ps";
const CLAUDE = "claude";

function sessionName(name) {
  if (name === undefined || name === DEFAULT_NAME) return "";
  return name;
}

export async function readOwnSession(exec) {
  const result = await exec("/bin/sh", ["-c", OWN_SESSION_SCRIPT]);
  if (result.code !== 0) throw new Error(`own session unreadable (${result.code})`);
  return sessionName(String(result.stdout).trim() || undefined);
}

export const registryDir = (home) => `${home}/.claude/sessions`;

const projectsDir = (home) => `${home}/.claude/projects`;

const validPid = (pid) => Number.isSafeInteger(pid) && pid > 0 && pid <= MAX_PID;

export function parseRegistry(text, name) {
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (data === null || typeof data !== "object") return null;
  if (data.kind !== "interactive") return null;
  if (!validPid(data.pid) || String(data.pid) !== REGISTRY_FILE.exec(name ?? "")?.[1]) return null;
  if (typeof data.sessionId !== "string" || !SESSION_ID.test(data.sessionId)) return null;
  return {
    pid: data.pid,
    session: data.sessionId,
    cwd: typeof data.cwd === "string" ? data.cwd : null,
    startedAt: Number(data.startedAt) || 0,
    updatedAt: Number(data.updatedAt) || Number(data.startedAt) || 0,
  };
}

export function projectFolder(cwd) {
  return String(cwd ?? "").replace(PROJECT_CHARS, "-");
}

function psLines(output) {
  const found = new Map();
  for (const line of String(output ?? "").split("\n")) {
    const match = PS_LINE.exec(line);
    if (match !== null) found.set(Number(match[1]), match[2]);
  }
  return found;
}

const isClaude = (argv) => argv.split(/\s/)[0].split("/").pop() === CLAUDE;

/** @param {(argv: string, pid: number) => boolean} [runs] */
export function terminalsOfPs(withEnv, argvOnly, runs = isClaude) {
  const found = new Map();
  const argvs = psLines(argvOnly);
  for (const [pid, line] of psLines(withEnv)) {
    const argv = argvs.get(pid);
    if (argv === undefined || !line.startsWith(argv)) continue;
    if (!runs(argv, pid)) continue;
    const env = line.slice(argv.length);
    const terminals = [...env.matchAll(TERMINAL_ENV)];
    if (terminals.length !== 1) continue;
    const terminal = terminals[0][1];
    const named =
      [...env.matchAll(SESSION_ENV)].at(-1)?.[1] ?? [...env.matchAll(SOCKET_ENV)].at(-1)?.[1];
    found.set(pid, { terminal, session: sessionName(named) });
  }
  return found;
}

export function retryDelay(step) {
  return RETRY_BACKOFF_MS[Math.min(Math.max(step, 0), RETRY_BACKOFF_MS.length - 1)];
}

const SAME_FIELDS = ["session", "transcript", "cwd", "at", "startedAt"];

export function sameClaude(left, right) {
  if (left.size !== right.size) return false;
  for (const [terminal, found] of left) {
    const other = right.get(terminal);
    if (other === undefined || SAME_FIELDS.some((field) => found[field] !== other[field]))
      return false;
  }
  return true;
}

export function knownTranscripts(files) {
  return new Map(
    [...files.values()]
      .filter((found) => found.transcript !== null)
      .map((found) => [found.session, found.transcript])
  );
}

export function claudeFiles(entries, owners, transcripts, session = null) {
  const found = new Map();
  for (const entry of entries) {
    const owner = owners.get(entry.pid);
    if (owner === undefined || (session !== null && owner.session !== session)) continue;
    const { terminal } = owner;
    const known = found.get(terminal);
    if (known !== undefined && known.startedAt >= entry.startedAt) continue;
    found.set(terminal, {
      session: entry.session,
      transcript: transcripts.get(entry.session) ?? null,
      cwd: entry.cwd,
      at: entry.updatedAt,
      startedAt: entry.startedAt,
    });
  }
  return found;
}

export function mergeFiles(hooked, claude) {
  const files = new Map(hooked);
  for (const [terminal, found] of claude) {
    if (found.transcript !== null) {
      files.set(terminal, { transcript: found.transcript, cwd: found.cwd, at: found.at });
    } else if (transcriptSession(files.get(terminal)?.transcript) !== found.session) {
      files.delete(terminal);
    }
  }
  return files;
}

export function pendingTranscripts(claude) {
  return [...claude.values()].some((found) => found.transcript === null);
}

async function holds(readdir, folder, name) {
  const names = await readdir(folder).catch(() => []);
  return names.includes(name);
}

export async function locateTranscript({ home, entry, readdir, sweep = true }) {
  const root = projectsDir(home);
  const name = `${entry.session}.jsonl`;
  const own = `${root}/${projectFolder(entry.cwd)}`;
  if (entry.cwd !== null && (await holds(readdir, own, name))) return `${own}/${name}`;
  if (!sweep) return null;
  const projects = await readdir(root).catch(() => []);
  for (const project of projects) {
    if (await holds(readdir, `${root}/${project}`, name)) return `${root}/${project}/${name}`;
  }
  return null;
}

export async function ownersOf(exec, entries, runs) {
  const pids = [...new Set(entries.map((entry) => entry.pid))].join(",");
  const [withEnv, argvOnly] = await Promise.all([
    exec(PS, ["eww", "-p", pids, "-o", "pid=,command="]),
    exec(PS, ["-ww", "-p", pids, "-o", "pid=,command="]),
  ]);
  return terminalsOfPs(withEnv.stdout, argvOnly.stdout, runs);
}

async function entryOf(readFile, dir, name) {
  try {
    return parseRegistry(await readFile(`${dir}/${name}`), name);
  } catch {
    return null;
  }
}

export async function scanClaudeSessions({
  home,
  readdir,
  readFile,
  exec,
  sweep = true,
  known = new Map(),
  session = null,
}) {
  const dir = registryDir(home);
  const names = (await readdir(dir).catch(() => [])).filter((name) => REGISTRY_FILE.test(name));
  const parsed = await Promise.all(names.map((name) => entryOf(readFile, dir, name)));
  const entries = parsed.filter((entry) => entry !== null);
  if (entries.length === 0) return new Map();
  const owners = await ownersOf(exec, entries);
  const live = entries.filter(
    (entry) =>
      owners.has(entry.pid) && (session === null || owners.get(entry.pid).session === session)
  );
  const located = await Promise.all(
    live.map(async (entry) => [
      entry.session,
      known.get(entry.session) ?? (await locateTranscript({ home, entry, readdir, sweep })),
    ])
  );
  return claudeFiles(live, owners, new Map(located.filter(([, path]) => path !== null)), session);
}
