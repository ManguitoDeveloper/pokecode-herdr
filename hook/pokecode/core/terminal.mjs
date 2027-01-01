import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FILE_MODE, ROOT, TERMINALS } from "./config.mjs";
import { ensurePrivateDirs, isLink, readJson, remove, writeJson } from "./files.mjs";
import { safe, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";
import { leadTranscript } from "./say.mjs";

const TERMINAL_VERSION = 1;
const UNRECORDED_HARNESS = "claude";
const TERMINAL_EVERY_MS = 60 * 1000;
const REVIVING_EVENTS = new Set(["session-start", "prompt"]);

const goneFile = (session) => join(TERMINALS, `.${safe(session)}.ended`);

const isFresh = (known, event) =>
  known?.session === event.sessionId &&
  known.harness === event.harness &&
  known.pid === process.ppid &&
  Math.abs(Date.now() - known.at) < TERMINAL_EVERY_MS;

const locked = (session, action) => {
  ensurePrivateDirs(TERMINALS);
  withLock(sessionLock(TERMINALS, session), action);
};

const endTerminal = (path, session) =>
  locked(session, () => {
    writeFileSync(goneFile(session), "", { mode: FILE_MODE });
    if (readJson(path)?.session === session) remove(path);
  });

export const noteTerminal = (event) => {
  const name = safe(process.env.HC_TERMINAL_ID);
  if (!name || !event.sessionId || event.agentId || [ROOT, TERMINALS].some(isLink)) return;
  const path = join(TERMINALS, `${name}.json`);
  if (event.harness === UNRECORDED_HARNESS) return remove(path);
  if (event.event === "session-end") return endTerminal(path, event.sessionId);
  if (REVIVING_EVENTS.has(event.event)) remove(goneFile(event.sessionId));
  if (isFresh(readJson(path), event)) return;
  locked(event.sessionId, () => {
    if (existsSync(goneFile(event.sessionId))) return;
    writeJson(path, {
      v: TERMINAL_VERSION,
      harness: event.harness,
      session: event.sessionId,
      pid: process.ppid,
      cwd: event.cwd,
      transcript: leadTranscript(event),
      at: Date.now(),
    });
  });
};
