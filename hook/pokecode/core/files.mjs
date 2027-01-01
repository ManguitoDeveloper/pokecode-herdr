import {
  chmodSync,
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DIR_MODE, FILE_MODE, ROOT } from "./config.mjs";
import { expandHome } from "./text.mjs";

const TAIL_BYTES = 512 * 1024;

export const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

export const remove = (path) => rmSync(path, { force: true });

export const writeJson = (path, data) => {
  const tmp = `${path}.${process.pid}.tmp`;
  remove(tmp);
  try {
    writeFileSync(tmp, JSON.stringify(data), { flag: "wx", mode: FILE_MODE });
    renameSync(tmp, path);
  } finally {
    remove(tmp);
  }
};

export const files = (dir) => {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
};

const dropStale = (path, cutoff) => {
  try {
    if (statSync(path).mtimeMs < cutoff) remove(path);
    return true;
  } catch {
    return false;
  }
};

export const isLink = (path) => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

export const ownFiles = (dir) => (isLink(dir) ? [] : files(dir));

export const prune = (dir, maxAgeMs) => {
  if (isLink(dir)) return;
  const cutoff = Date.now() - maxAgeMs;
  for (const name of files(dir)) dropStale(join(dir, name), cutoff);
};

export const olderThan = (path, ms) => {
  try {
    return Math.abs(Date.now() - statSync(path).mtimeMs) >= ms;
  } catch {
    return null;
  }
};

export const ensurePrivateDirs = (...dirs) => {
  const own = [ROOT, ...dirs];
  if (own.some(isLink)) throw new Error("the state folder is a link");
  for (const dir of dirs) mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  for (const dir of own) chmodSync(dir, DIR_MODE);
};

const readTail = (path, bytes) => {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    const text = buffer.toString("utf8");
    return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
  } finally {
    closeSync(fd);
  }
};

const parsedLine = (line) => {
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
};

export const readRecords = (path, bytes = TAIL_BYTES) => {
  try {
    return readTail(expandHome(path), bytes).split("\n").flatMap(parsedLine);
  } catch {
    return [];
  }
};
