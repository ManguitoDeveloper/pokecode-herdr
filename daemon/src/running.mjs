import { execFile } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { sameSession } from "./claims.mjs";
import { EngineError } from "./engine-error.mjs";
import { elapsedMs } from "./engine-process.mjs";
import { pidAlive } from "./lifecycle.mjs";

const PS = "/bin/ps";
const PS_MS = 5000;
const ENTRY_BYTES = 65536;
const START_SLACK_MS = 5000;
const REREAD_MS = 50;
const ENTRY_FILE = /^([1-9]\d{0,9})\.json$/;
const PROCESS_ROW = /^\s*(\d+)\s+([\d:-]+)\s+(.*?)\s*$/;
const TERMINAL_ENV = /(?:^|\s)HC_TERMINAL_ID=([A-Za-z0-9_.:-]{1,80})(?=\s|$)/g;

const ps = (args) =>
  new Promise((resolve) => {
    execFile(PS, args, { timeout: PS_MS, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) =>
      resolve(error ? null : stdout.replace(/\n$/, ""))
    );
  });

function terminalOf(withEnv, command) {
  if (withEnv === null || !withEnv.startsWith(command)) return null;
  const found = [...withEnv.slice(command.length).matchAll(TERMINAL_ENV)];
  return found.length === 1 ? found[0][1] : null;
}

export async function inspectProcess(pid) {
  const row = await ps(["-ww", "-o", "ppid=,etime=,command=", "-p", String(pid)]);
  const [, ppid, elapsed, command] = PROCESS_ROW.exec(row ?? "") ?? [];
  if (command === undefined) return null;
  const withEnv = await ps(["eww", "-o", "command=", "-p", String(pid)]);
  return {
    ppid: Number(ppid),
    elapsedMs: elapsedMs(elapsed),
    terminal: terminalOf(withEnv, command),
  };
}

async function readEntry(file) {
  const info = await stat(file);
  if (!info.isFile() || info.size > ENTRY_BYTES) return null;
  return JSON.parse(await readFile(file, "utf8"));
}

async function entryOf(dir, name) {
  const file = join(dir, name);
  const data = await readEntry(file).catch(async (error) => {
    if (error.code === "ENOENT") return null;
    await sleep(REREAD_MS);
    return readEntry(file).catch(() => null);
  });
  const pid = Number(ENTRY_FILE.exec(name)[1]);
  if (data?.pid !== pid) return null;
  return { pid, session: data.sessionId, startedAt: Number(data.startedAt) || 0 };
}

async function namesIn(dir) {
  try {
    return await readdir(dir);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw new EngineError("engine", "could not read Claude's list of running sessions");
  }
}

const reusedPid = (entry, found, now) =>
  entry.startedAt > 0 && now - found.elapsedMs > entry.startedAt + START_SLACK_MS;

const placeOf = ({ terminal }) => (terminal ? { where: "herdr", terminal } : { where: "outside" });

/** @param {{ dir: string, self?: number, now?: () => number, alive?: (pid: number) => boolean, inspect?: typeof inspectProcess }} options */
export function createRunning({
  dir,
  self = process.pid,
  now = Date.now,
  alive = pidAlive,
  inspect = inspectProcess,
}) {
  async function holderOf(entry) {
    if (entry.pid === self || !alive(entry.pid)) return null;
    const found = await inspect(entry.pid);
    if (found === null) return alive(entry.pid) ? { where: "outside" } : null;
    if (found.ppid === self || reusedPid(entry, found, now())) return null;
    return placeOf(found);
  }

  return async function occupant(session) {
    const names = await namesIn(dir);
    const entries = await Promise.all(
      names.filter((name) => ENTRY_FILE.test(name)).map((name) => entryOf(dir, name))
    );
    const mine = entries.filter((entry) => entry && sameSession(entry.session, session));
    const holders = (await Promise.all(mine.map(holderOf))).filter(Boolean);
    return holders.find((holder) => holder.where === "herdr") ?? holders[0] ?? null;
  };
}
