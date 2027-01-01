import { join } from "node:path";
import { PROGRESS } from "./config.mjs";
import { ensurePrivateDirs, prune, readJson, writeJson } from "./files.mjs";
import { safe, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";

const POINTER_VERSION = 1;
const PROGRESS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const progressFile = (session) => join(PROGRESS, `${safe(session)}.json`);

const isTopic = (entry) => typeof entry?.topic === "string";

const isTask = (task) => typeof task?.subject === "string";

export const readPointer = (session) => {
  const known = readJson(progressFile(session));
  if (known?.v !== POINTER_VERSION) return null;
  const { topics, tasks } = known;
  if (!Array.isArray(topics) || !Array.isArray(tasks)) return null;
  return { ...known, topics: topics.filter(isTopic), tasks: tasks.filter(isTask) };
};

const ownFolder = (event) => (event.agentId ? null : event.cwd);

export const blankPointer = (event) => ({
  v: POINTER_VERSION,
  session: event.sessionId,
  terminal: event.terminal,
  cwd: ownFolder(event),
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
    cwd: ownFolder(event) ?? pointer.cwd,
    updated: Date.now(),
    harness: event.harness,
  });
  prune(PROGRESS, PROGRESS_MAX_AGE_MS);
};

export const changePointer = (event, change) => {
  ensurePrivateDirs(PROGRESS);
  withLock(sessionLock(PROGRESS, event.sessionId), () => {
    const changed = change(readPointer(event.sessionId) ?? blankPointer(event));
    if (changed) savePointer(event, changed);
  });
};
