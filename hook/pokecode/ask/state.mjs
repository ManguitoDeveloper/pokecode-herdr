import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const RECORD_FILE = "daemon.json";
const RECORD_BYTES = 65536;
const OTHERS = 0o077;
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

export const stateDir = () => {
  const override = process.env.POKECODE_STATE;
  if (override) return resolve(override);
  return join(homedir(), ".local", "state", "pokecode", "pokecode");
};

export const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

const trusted = (stats) =>
  stats.isFile() &&
  stats.uid === process.getuid?.() &&
  (stats.mode & OTHERS) === 0 &&
  stats.size <= RECORD_BYTES;

const readOwn = (path) => {
  const file = openSync(path, OPEN_FLAGS);
  try {
    return trusted(fstatSync(file)) ? JSON.parse(readFileSync(file, "utf8")) : null;
  } finally {
    closeSync(file);
  }
};

const usable = ({ port, token, pid }) =>
  Number.isInteger(port) &&
  port > 0 &&
  port < 65536 &&
  typeof token === "string" &&
  token !== "" &&
  alive(pid);

export function engineRecord() {
  const record = readOwn(join(stateDir(), RECORD_FILE));
  return record && usable(record) ? record : null;
}
