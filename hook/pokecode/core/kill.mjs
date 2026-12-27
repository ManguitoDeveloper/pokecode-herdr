import { writeCue, dropFinishCues } from "./cues.mjs";
import { AGENTS, INHERIT } from "./config.mjs";
import { readJson, remove, writeJson } from "./files.mjs";
import { hasEnded } from "./helpers.mjs";
import { agentFile, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";

const flagStopped = (event, id) =>
  writeJson(agentFile(event.sessionId, id, "stop"), { harness: event.harness });

const markStopped = (event, id, done) => {
  if (done.stopped) return;
  flagStopped(event, id);
  writeJson(agentFile(event.sessionId, id, "done"), { ...done, stopped: true });
  dropFinishCues(event.sessionId, id);
  writeCue(event, "agentFail", id);
};

const stopHelper = (event, id) => {
  const start = readJson(agentFile(event.sessionId, id, "start"));
  if (!start) return;
  const done = readJson(agentFile(event.sessionId, id, "done"));
  if (hasEnded(start, done)) return markStopped(event, start.id, done);
  const desc = readJson(agentFile(event.sessionId, id, "desc"));
  flagStopped(event, id);
  writeJson(agentFile(event.sessionId, id, "done"), {
    id: start.id,
    type: start.type,
    session: start.session,
    terminal: start.terminal ?? null,
    cwd: start.cwd ?? null,
    description: start.description || desc?.description || "",
    model: start.model ?? INHERIT,
    effort: start.effort ?? INHERIT,
    output: "",
    stopped: true,
    ended: Date.now(),
    harness: event.harness,
  });
  remove(agentFile(event.sessionId, id, "say"));
  writeCue(event, "agentFail", start.id);
};

export const onTaskStop = (event) => {
  if (event.tool !== "agent-stop") return;
  const id = event.input.taskId;
  if (!id) return;
  withLock(sessionLock(AGENTS, event.sessionId), () => stopHelper(event, id));
};
