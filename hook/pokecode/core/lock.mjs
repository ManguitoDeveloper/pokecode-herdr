import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { FILE_MODE } from "./config.mjs";
import { olderThan, remove } from "./files.mjs";

const LOCK_WAIT_MS = 500;
const LOCK_STALE_MS = 2000;
const LOCK_RETRY_MS = 5;

export const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const tryLock = (path) => {
  try {
    writeFileSync(path, String(process.pid), { flag: "wx", mode: FILE_MODE });
    return true;
  } catch {
    return false;
  }
};

export const take = (path) => {
  const claimed = `${path}.${process.pid}.claimed`;
  try {
    renameSync(path, claimed);
  } catch {
    return false;
  }
  remove(claimed);
  return true;
};

const breakStale = (path) => {
  const gate = `${path}.break`;
  if (!tryLock(gate)) {
    if (olderThan(gate, LOCK_STALE_MS)) take(gate);
    return false;
  }
  try {
    return Boolean(olderThan(path, LOCK_STALE_MS)) && take(path);
  } finally {
    remove(gate);
  }
};

const takeLock = (path) => {
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (Date.now() < deadline) {
    if (tryLock(path)) return true;
    if (olderThan(path, LOCK_STALE_MS) && breakStale(path)) continue;
    pause(LOCK_RETRY_MS);
  }
  return false;
};

const ownerOf = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

const releaseLock = (path) => {
  if (ownerOf(path) === String(process.pid)) remove(path);
};

export const withLock = (path, action) => {
  const held = takeLock(path);
  try {
    return action();
  } finally {
    if (held) releaseLock(path);
  }
};
