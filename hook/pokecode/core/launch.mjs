import { AGENTS, DEFAULT_TYPE } from "./config.mjs";
import { readJson, remove, writeJson } from "./files.mjs";
import { isOver, sessionOver } from "./helpers.mjs";
import { agentFile, endedFile, sessionLock } from "./ids.mjs";
import { withLock } from "./lock.mjs";
import { dropPending, queuePending } from "./pending.mjs";
import { configured, retyped } from "./roles.mjs";
import { startLine, writeLine, writeSay } from "./say.mjs";
import { spoken } from "./text.mjs";

export const onLaunch = (event) => {
  const type = event.input.agentType || DEFAULT_TYPE;
  const at = Date.now();
  remove(endedFile(event.sessionId));
  queuePending(event, type, at);
  if (event.agentId) return;
  const text = spoken(event.input.description);
  if (text || !event.silentUnnamed) writeSay(event, { kind: "launch", type, text });
};

const nameHelper = (event, id, description, settings) => {
  const path = agentFile(event.sessionId, id, "start");
  const start = readJson(path);
  if (!start) return;
  const typed = retyped(start, event.launched.type, settings);
  if (start.description === description && !typed.type) return;
  writeJson(path, { ...start, ...typed, description });
  if (isOver(event.sessionId, id, start)) return;
  if (readJson(agentFile(event.sessionId, id, "say"))?.kind !== "start") return;
  writeLine(event, id, { agent: id, kind: "start", text: startLine(description) });
};

export const onLaunched = (event, adapter) => {
  if (!event.launched) return;
  const { id, type } = event.launched;
  const session = event.sessionId;
  const description = spoken(event.launched.description);
  const settings = type ? configured(type, event.cwd, adapter) : null;
  withLock(sessionLock(AGENTS, session), () => {
    dropPending(session, event.callId);
    if (sessionOver(session, id)) return;
    const named = { description, type, harness: event.harness };
    writeJson(agentFile(session, id, "named"), named);
    nameHelper(event, id, description, settings);
  });
};
