import { join } from "node:path";
import { bashCue, sessionCue } from "../../pokecode-cues.mjs";
import { CUES } from "./config.mjs";
import { ensurePrivateDirs, files, prune, readJson, remove, writeJson } from "./files.mjs";

const CUE_MAX_AGE_MS = 60 * 1000;
const CUE_VERSION = 1;
const HELPER_CUES = new Set(["agentDone", "agentFail", "allDone", "gateFail", "gatePass"]);

let cueCount = 0;

export const writeCue = (event, name, agent = event.agentId) => {
  if (!name) return;
  ensurePrivateDirs(CUES);
  const at = Date.now();
  writeJson(join(CUES, `${at}-${process.pid}-${cueCount++}.json`), {
    v: CUE_VERSION,
    event: name,
    session: event.sessionId ?? null,
    agent,
    at,
    harness: event.harness,
  });
  prune(CUES, CUE_MAX_AGE_MS);
};

export const dropFinishCues = (session, agent) => {
  for (const name of files(CUES)) {
    const cue = readJson(join(CUES, name));
    if (cue?.session === session && cue.agent === agent && HELPER_CUES.has(cue.event))
      remove(join(CUES, name));
  }
};

const onShell = (ok) => (event) => {
  if (event.tool !== "shell") return;
  const name = bashCue({
    command: event.input.command,
    ok,
    agent: event.agentId,
    interrupt: event.interrupt,
    background: event.input.background,
  });
  writeCue(event, name);
};

export const onSessionCue = (name) => (event) =>
  writeCue(event, sessionCue(name, { source: event.source, reason: event.reason }), null);

export const CUE_HANDLERS = {
  "post-tool": onShell(true),
  "tool-failed": onShell(false),
  "session-start": onSessionCue("SessionStart"),
  compact: onSessionCue("PostCompact"),
  "stop-failed": onSessionCue("StopFailure"),
};
