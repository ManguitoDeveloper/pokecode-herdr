import { home, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { exec } from "../../../shared/lib/io/commands.js";

const LOG_DIR = ".local/state/pokecode/logs";
const LOG_PREFIX = "no-input-box-";
const MISMATCH_PREFIX = "ask-mismatch-";
const GUEST_PREFIX = "guest-screen-";
export const GUEST_KEEP = 3;
export const GUEST_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const LOG_SUFFIX = ".txt";
export const LOG_KEEP = 20;

export function staleLogs(names, keep = LOG_KEEP, prefix = LOG_PREFIX) {
  const mine = names.filter((name) => name.startsWith(prefix) && name.endsWith(LOG_SUFFIX)).sort();
  return mine.slice(0, Math.max(0, mine.length - keep));
}

export function logName(at, prefix = LOG_PREFIX) {
  const stamp = new Date(at).toISOString().replace(/[:.]/g, "-");
  return `${prefix}${stamp}${LOG_SUFFIX}`;
}

export function createScreenSaver({
  dir,
  writeText,
  makeDir,
  listDir,
  remove,
  now = () => Date.now(),
  keep = LOG_KEEP,
  maxAgeMs = null,
  prefix = LOG_PREFIX,
}) {
  const expired = (names) => {
    if (maxAgeMs === null) return [];
    const oldest = logName(now() - maxAgeMs, prefix);
    return names.filter((name) => name.startsWith(prefix) && name < oldest);
  };
  return async (screen) => {
    await makeDir(dir);
    await writeText(`${dir}/${logName(now(), prefix)}`, String(screen));
    const names = (await listDir(dir)) ?? [];
    const stale = new Set([...staleLogs(names, keep, prefix), ...expired(names)]);
    await Promise.all([...stale].map((name) => remove(`${dir}/${name}`).catch(() => null)));
  };
}

export function shellDisk(run) {
  const succeed = async (command, args) => {
    const result = await run(command, args);
    if (result.code !== 0) throw new Error(`${command} failed (${result.code})`);
  };
  return {
    makeDir: (path) => succeed("/bin/mkdir", ["-p", "-m", "700", path]),
    remove: (path) => succeed("/bin/rm", ["-f", path]),
    restrict: (path) => succeed("/bin/chmod", ["600", path]),
  };
}

const herdrSaver = (prefix) => (text) =>
  createScreenSaver({
    dir: `${home()}/${LOG_DIR}`,
    writeText: (path, body) => writeTextFile(path, body, null),
    listDir: (path) => fs.readdir(path),
    prefix,
    ...shellDisk(exec),
  })(text);

export const herdrScreenSaver = herdrSaver(LOG_PREFIX);

export const herdrMismatchSaver = herdrSaver(MISMATCH_PREFIX);

export function privateDisk(run, writeText) {
  const disk = shellDisk(run);
  return {
    ...disk,
    writeText: async (path, body) => {
      await writeText(path, "", null);
      await disk.restrict(path);
      await writeText(path, body, "");
      await disk.restrict(path);
    },
  };
}

export const herdrGuestScreenSaver = (text) =>
  createScreenSaver({
    dir: `${home()}/${LOG_DIR}`,
    listDir: (path) => fs.readdir(path),
    prefix: GUEST_PREFIX,
    keep: GUEST_KEEP,
    maxAgeMs: GUEST_MAX_AGE_MS,
    ...privateDisk(exec, writeTextFile),
  })(text);
