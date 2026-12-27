import { join } from "node:path";
import { PROGRESS } from "./config.mjs";
import { ensurePrivateDirs, prune, readJson, writeJson } from "./files.mjs";
import { safe, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";

const POINTER_VERSION = 1;
const PROGRESS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const progressFile = (session) => join(PROGRESS, `${safe(session)}.json`);

const readPointer = (session) => {
  const known = readJson(progressFile(session));
  return known?.v === POINTER_VERSION && Array.isArray(known.topics) && Array.isArray(known.tasks)
    ? known
    : null;
};

const blankPointer = (event) => ({
  v: POINTER_VERSION,
  session: event.sessionId,
  terminal: event.terminal,
  cwd: event.cwd,
  updated: 0,
  topics: [],
  approved: null,
  tasks: [],
  next: null,
});

const savePointer = (event, pointer) => {
  writeJson(progressFile(event.sessionId), {
    ...pointer,
    terminal: event.terminal ?? pointer.terminal,
    cwd: event.cwd ?? pointer.cwd,
    updated: Date.now(),
    harness: event.harness,
  });
  prune(PROGRESS, PROGRESS_MAX_AGE_MS);
};

export const changePointer = (event, change, { create = true } = {}) => {
  if (!create && !readPointer(event.sessionId)) return;
  ensurePrivateDirs(PROGRESS);
  withLock(sessionLock(PROGRESS, event.sessionId), () => {
    const changed = change(readPointer(event.sessionId) ?? blankPointer(event));
    if (changed) savePointer(event, changed);
  });
};
